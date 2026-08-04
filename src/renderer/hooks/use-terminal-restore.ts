import { useEffect, useRef } from 'react'
import type { Terminal as TerminalRecord } from '@/types/folder'
import { useFolderStore } from '../stores/folder-store'
import { useTerminalStore } from '../stores/terminal-store'
import { useTerminalPanelStore } from '../stores/terminal-panel-store'
import { useAppSettingsStore } from '../stores/app-settings-store'
import { terminalApi } from '@/lib/api'
import { shellApi } from '@/lib/shell-api'
import { resolveEnvForSpawn } from '@/lib/env-parser'
import {
  loadPersistedTerminals,
  saveTerminalLayout,
  setTerminalRestoreInProgress
} from './useTerminalAutoSave'
import type { PersistedTerminalLayout } from '../../shared/types/persistence.types'
import {
  beginFolderContinuityCorrelation,
  recordTerminalContinuityEvent as emitTerminalContinuityEvent
} from '@/lib/terminal-continuity-instrumentation'

const RESTORE_RETRY_DELAY_MS = 100
const MAX_RESTORE_RETRIES = 10

type RestoreAttemptStatus = 'completed' | 'blocked' | 'failed'

const FOLDER_RESTORE_LOCKS = new Set<string>()
const TERMINALS_PENDING_PTY_ASSIGNMENT = new Set<string>()

export function isTerminalPendingPtyAssignment(terminalStoreId: string): boolean {
  return TERMINALS_PENDING_PTY_ASSIGNMENT.has(terminalStoreId)
}

// DEBUG: Track spawn calls globally
const SPAWN_TRACKER = new Map<string, number>()
const RESTORE_CALL_STACK: string[] = []

// CRITICAL: Global spawn lock with owner tracking to prevent race conditions
let GLOBAL_SPAWN_LOCK_OWNER: string | null = null
let SPAWN_CALL_COUNT = 0
const MAX_SPAWN_LIMIT = 50 // Safety limit

/**
 * Acquire the global spawn lock
 * @returns true if lock was acquired, false if already held by another caller
 */
function acquireGlobalSpawnLock(ownerId: string): boolean {
  if (GLOBAL_SPAWN_LOCK_OWNER !== null) {
    debugLog('SPAWN_LOCK', `LOCK ACQUIRE FAILED [${ownerId}]`, {
      owner: GLOBAL_SPAWN_LOCK_OWNER
    })
    return false
  }
  GLOBAL_SPAWN_LOCK_OWNER = ownerId
  debugLog('SPAWN_LOCK', `LOCK ACQUIRED [${ownerId}]`)
  return true
}

/**
 * Release the global spawn lock
 * @param ownerId The caller ID attempting to release
 */
function releaseGlobalSpawnLock(ownerId: string): void {
  if (GLOBAL_SPAWN_LOCK_OWNER === ownerId) {
    GLOBAL_SPAWN_LOCK_OWNER = null
    debugLog('SPAWN_LOCK', `LOCK RELEASED [${ownerId}]`)
  } else {
    debugLog('SPAWN_LOCK', `LOCK RELEASE FAILED [${ownerId}] - owned by ${GLOBAL_SPAWN_LOCK_OWNER}`)
  }
}

function resetSpawnCallCount(sessionId: string): void {
  SPAWN_CALL_COUNT = 0
  debugLog('SPAWN_LOCK', `RESET SPAWN COUNT [${sessionId}]`)
}

async function cleanupSpawnedPtys(
  terminals: Array<{ ptyId?: string }>,
  restoreId: string,
  phase: string
): Promise<void> {
  const ptyIds = Array.from(
    new Set(terminals.map((terminal) => terminal.ptyId).filter((ptyId): ptyId is string => !!ptyId))
  )

  if (ptyIds.length === 0) {
    return
  }

  debugLog('restoreFromLayout', `CLEANING UP SPAWNED PTYS [${restoreId}]`, {
    phase,
    ptyIds
  })

  for (const ptyId of ptyIds) {
    const killResult = await terminalApi.kill(ptyId)
    if (!killResult.success) {
      console.error('Failed to kill cancelled restore PTY:', killResult.error)
    }
  }
}

const IS_DEV = import.meta.env.DEV

function debugLog(category: string, message: string, data?: unknown) {
  if (!IS_DEV) return
  const timestamp = new Date().toISOString().split('T')[1].slice(0, 12)
  const prefix = `[${timestamp}] [${category}]`
  if (data) {
    console.log(prefix, message, data)
  } else {
    console.log(prefix, message)
  }
}

function debugTerminalContinuityEvent(event: string, details: Record<string, unknown>): void {
  debugLog('TERMINAL_CONTINUITY', event, details)
}

// Summary interval tracker
let summaryInterval: ReturnType<typeof setInterval> | null = null

export function printTerminalSummary(): void {
  const terminalStore = useTerminalStore.getState()
  const folderStore = useFolderStore.getState()

  console.log('═══════════════════════════════════════════════════════════════')
  console.log('[TERMINAL SPAWN TRACKER SUMMARY]', {
    timestamp: new Date().toISOString(),
    totalTerminalsInStore: terminalStore.terminals.length,
    terminalsByFolder: terminalStore.terminals.reduce(
      (acc, t) => {
        acc[t.folderId] = (acc[t.folderId] || 0) + 1
        return acc
      },
      {} as Record<string, number>
    ),
    activeFolderId: folderStore.activeFolderId,
    spawnTrackerEntries: Array.from(SPAWN_TRACKER.entries()),
    restoreLocks: Array.from(FOLDER_RESTORE_LOCKS),
    restoreCallStack: [...RESTORE_CALL_STACK],
    terminalsWithPtyId: terminalStore.terminals.filter((t) => t.ptyId).length,
    terminalsWithoutPtyId: terminalStore.terminals.filter((t) => !t.ptyId).length
  })
  console.log('═══════════════════════════════════════════════════════════════')
}

export function startPeriodicSummary(intervalMs: number = 5000): () => void {
  if (summaryInterval) clearInterval(summaryInterval)
  summaryInterval = setInterval(printTerminalSummary, intervalMs)
  return () => {
    if (summaryInterval) {
      clearInterval(summaryInterval)
      summaryInterval = null
    }
  }
}

// Make summary available globally for debugging
if (typeof window !== 'undefined' && IS_DEV) {
  ;(window as unknown as Record<string, unknown>).__SHOJI_DEBUG__ = {
    printTerminalSummary,
    startPeriodicSummary,
    SPAWN_TRACKER,
    FOLDER_RESTORE_LOCKS,
    RESTORE_CALL_STACK,
    get GLOBAL_SPAWN_LOCK_OWNER() {
      return GLOBAL_SPAWN_LOCK_OWNER
    },
    SPAWN_CALL_COUNT,
    MAX_SPAWN_LIMIT,
    resetSpawnCount: () => {
      SPAWN_CALL_COUNT = 0
      GLOBAL_SPAWN_LOCK_OWNER = null
    }
  }
}

export function normalizeShellForStartup(shell?: string): string {
  const fallback = 'powershell'
  if (!shell) return fallback

  if (
    typeof window !== 'undefined' &&
    typeof (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ !== 'undefined'
  ) {
    const isWindows = typeof navigator !== 'undefined' && /win/i.test(navigator.platform)
    if (isWindows) {
      const normalized = shell.trim().toLowerCase()
      if (normalized === 'cmd' || normalized === 'cmd.exe') {
        return fallback
      }
    }
  }

  return shell
}

/**
 * Resolve shell identifier to an absolute path.
 * If the shell is already a path (contains \ or /), return it as-is.
 * If it's just a name (e.g., "pwsh", "bash"), look up the path from available shells.
 * Also matches by executable basename (e.g., "pwsh.exe" matches shell with path ending in "pwsh.exe").
 */
async function resolveShellToPath(shell: string): Promise<string> {
  // If shell is already a path, return it as-is
  if (shell.includes('\\') || shell.includes('/')) {
    return shell
  }

  // Otherwise, look up the path from available shells
  try {
    const result = await shellApi.getAvailableShells()
    if (result.success && result.data.available) {
      // Match by name or by executable basename
      const match = result.data.available.find((s) => {
        if (s.name === shell) return true
        // Also match by basename of path (e.g., "pwsh.exe" matches "C:\...\pwsh.exe")
        const pathBasename = s.path.split(/[\\/]/).pop()
        return pathBasename === shell
      })
      if (match) {
        return match.path
      }
    }
  } catch (error) {
    console.error('Failed to resolve shell path:', error)
  }

  // Fallback: return original value
  return shell
}

/**
 * Hook to restore terminals when switching folders
 * Loads persisted terminal layout and creates terminal instances
 */
export function useTerminalRestore(): void {
  const activeFolderId = useFolderStore((state) => state.activeFolderId)
  const previousFolderIdRef = useRef<string>('')
  // FIX #4: Use Set instead of boolean to track multiple restoring folders
  const isRestoringRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const callId = Math.random().toString(36).slice(2, 9)
    RESTORE_CALL_STACK.push(callId)

    debugLog('useTerminalRestore', `EFFECT RUN [callId: ${callId}]`, {
      activeFolderId,
      previousFolderId: previousFolderIdRef.current,
      isRestoring: Array.from(isRestoringRef.current),
      hasLock: FOLDER_RESTORE_LOCKS.has(activeFolderId || ''),
      locks: Array.from(FOLDER_RESTORE_LOCKS),
      callStack: [...RESTORE_CALL_STACK]
    })

    // Skip if no folder selected or same folder
    if (!activeFolderId || activeFolderId === previousFolderIdRef.current) {
      debugLog('useTerminalRestore', `SKIPPED [${callId}]: no folder or same folder`)
      const idx = RESTORE_CALL_STACK.indexOf(callId)
      if (idx > -1) RESTORE_CALL_STACK.splice(idx, 1)
      return
    }

    // FIX #4: Check if this specific folder is already being restored
    if (isRestoringRef.current.has(activeFolderId) || FOLDER_RESTORE_LOCKS.has(activeFolderId)) {
      debugLog('useTerminalRestore', `SKIPPED [${callId}]: already restoring`, {
        isRestoring: Array.from(isRestoringRef.current),
        hasLock: FOLDER_RESTORE_LOCKS.has(activeFolderId)
      })
      const idx = RESTORE_CALL_STACK.indexOf(callId)
      if (idx > -1) RESTORE_CALL_STACK.splice(idx, 1)
      return
    }

    // Set flag immediately to prevent race condition
    isRestoringRef.current.add(activeFolderId)
    FOLDER_RESTORE_LOCKS.add(activeFolderId)
    const folderIdToRestore = activeFolderId
    const restoreOwnerId = `${folderIdToRestore}:${callId}`
    setTerminalRestoreInProgress(folderIdToRestore, true, restoreOwnerId)

    debugLog('useTerminalRestore', `STARTING RESTORE [${callId}]`, {
      folderId: folderIdToRestore
    })

    // FIX #3: Capture ACTUAL previous folder ID BEFORE overwriting the ref
    // This is critical for the PTY cleanup logic below
    const actualPreviousFolderId = previousFolderIdRef.current
    const continuityCorrelationId = beginFolderContinuityCorrelation(folderIdToRestore)

    emitTerminalContinuityEvent({
      name: 'folder-switch-start',
      correlationId: continuityCorrelationId,
      folderId: folderIdToRestore,
      details: {
        previousFolderId: actualPreviousFolderId || undefined,
        trigger: 'active-folder-changed',
        callId,
        restoreOwnerId
      }
    })

    // FIX #3: Move previousFolderIdRef update BEFORE async to prevent rapid switch bugs
    previousFolderIdRef.current = folderIdToRestore

    // FIX #5: Add cancellation token to handle cleanup properly
    let cancelled = false
    const cancelRestore = () => {
      cancelled = true
    }
    const isCancelled = (): boolean =>
      cancelled || previousFolderIdRef.current !== folderIdToRestore

    const restoreTerminals = async (): Promise<void> => {
      try {
        // Check for cancellation before starting
        if (isCancelled()) {
          debugLog('useTerminalRestore', `CANCELLED [${callId}] before restore`)
          return
        }

        // Save layout for crash recovery purposes, but preserve live PTYs
        // PTYs are kept alive across folder switches to preserve TUI sessions
        if (actualPreviousFolderId && actualPreviousFolderId !== folderIdToRestore) {
          await saveTerminalLayout(actualPreviousFolderId, {
            correlationId: continuityCorrelationId,
            reason: 'folder-switch',
            targetFolderId: folderIdToRestore
          })
        }

        if (isCancelled()) {
          debugLog('useTerminalRestore', `CANCELLED [${callId}] after save`)
          return
        }

        const terminalStore = useTerminalStore.getState()
        const existingTerminals = terminalStore.terminals.filter(
          (t) => t.folderId === folderIdToRestore
        )
        const liveFolderTerminals = existingTerminals.filter((terminal) => !!terminal.ptyId)

        if (liveFolderTerminals.length > 0) {
          emitTerminalContinuityEvent({
            name: 'restore-path-selected',
            correlationId: continuityCorrelationId,
            folderId: folderIdToRestore,
            details: {
              path: 'live-pty',
              liveTerminalCount: liveFolderTerminals.length
            }
          })

          const layout = await loadPersistedTerminals(folderIdToRestore)
          if (isCancelled()) {
            debugLog('useTerminalRestore', `CANCELLED [${callId}] after live layout load`)
            return
          }

          reconcilePersistedHistoryIntoLiveTerminals(liveFolderTerminals, layout)
          const terminalIdToSelect = selectTerminalForFolder(liveFolderTerminals, layout)

          if (isCancelled()) {
            debugLog('useTerminalRestore', `CANCELLED [${callId}] before terminal selection`)
            return
          }

          if (terminalIdToSelect) {
            // Selecting through the panel keeps the dock's tab and the terminal
            // store's activeTerminalId in step
            useTerminalPanelStore
              .getState()
              .setActiveTab(folderIdToRestore, terminalIdToSelect)
          }

          emitTerminalContinuityEvent({
            name: 'restore-complete',
            correlationId: continuityCorrelationId,
            folderId: folderIdToRestore,
            terminalId: terminalIdToSelect ?? undefined,
            details: {
              path: 'live-pty',
              liveTerminalCount: liveFolderTerminals.length,
              persistedLayoutLoaded: layout !== null
            }
          })
          return
        }

        // No terminals in memory - load from disk or create default
        const layout = await loadPersistedTerminals(folderIdToRestore)
        if (isCancelled()) {
          debugLog('useTerminalRestore', `CANCELLED [${callId}] after persisted layout load`)
          return
        }

        const restoreMode = layout && layout.terminals.length > 0 ? 'layout' : 'default'
        emitTerminalContinuityEvent({
          name: 'restore-path-selected',
          correlationId: continuityCorrelationId,
          folderId: folderIdToRestore,
          details: {
            path: restoreMode === 'layout' ? 'persisted-replay' : 'default-terminal',
            persistedTerminalCount: layout?.terminals.length ?? 0
          }
        })

        let attempt = 0

        while (!isCancelled()) {
          const restoreResult =
            restoreMode === 'layout'
              ? await restoreFromLayout(folderIdToRestore, layout!, isCancelled)
              : await createDefaultTerminal(folderIdToRestore, isCancelled)

          if (restoreResult.status === 'completed') {
            if (!isCancelled()) {
              emitTerminalContinuityEvent({
                name: 'restore-complete',
                correlationId: continuityCorrelationId,
                folderId: folderIdToRestore,
                terminalId: restoreResult.selectedTerminalId,
                details: {
                  path: restoreResult.path,
                  persistedTerminalCount: layout?.terminals.length ?? 0,
                  restoredTerminalCount: restoreResult.restoredTerminalCount ?? 0,
                  attempt
                }
              })
            }
            break
          }

          if (restoreResult.status === 'cancelled') {
            break
          }

          if (restoreResult.status === 'failed') {
            emitTerminalContinuityEvent({
              name: 'restore-failed',
              correlationId: continuityCorrelationId,
              folderId: folderIdToRestore,
              details: {
                callId,
                attempt,
                reason: 'permanent-restore-failure',
                path: restoreResult.path
              }
            })
            break
          }

          attempt += 1
          const retryDelayMs = RESTORE_RETRY_DELAY_MS * attempt
          emitTerminalContinuityEvent({
            name: 'restore-failed',
            correlationId: continuityCorrelationId,
            folderId: folderIdToRestore,
            details: {
              callId,
              attempt,
              reason: attempt >= MAX_RESTORE_RETRIES ? 'retry-limit-reached' : 'spawn-blocked',
              owner: GLOBAL_SPAWN_LOCK_OWNER,
              path: restoreMode === 'layout' ? 'persisted-replay' : 'default-terminal',
              nextDelayMs: attempt >= MAX_RESTORE_RETRIES ? undefined : retryDelayMs
            }
          })

          if (attempt >= MAX_RESTORE_RETRIES) {
            break
          }

          await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
        }
      } catch (err: unknown) {
        debugLog('useTerminalRestore', `RESTORE ERROR [${callId}]`, {
          error: err instanceof Error ? err.message : String(err)
        })
        emitTerminalContinuityEvent({
          name: 'restore-failed',
          correlationId: continuityCorrelationId,
          folderId: folderIdToRestore,
          details: {
            callId,
            error: err instanceof Error ? err.message : String(err)
          }
        })
        console.error('Failed to restore terminals:', err)
        if (isCancelled()) {
          debugLog('useTerminalRestore', `CANCELLED [${callId}] after error`)
          return
        }
        // Fall back to default terminal
        await createDefaultTerminal(folderIdToRestore, isCancelled)
      } finally {
        // Only clean up if this restore was not cancelled
        if (
          !cancelled &&
          isRestoringRef.current.has(folderIdToRestore) &&
          FOLDER_RESTORE_LOCKS.has(folderIdToRestore)
        ) {
          debugLog('useTerminalRestore', `RESTORE COMPLETE [${callId}]`, {
            folderId: folderIdToRestore
          })
          isRestoringRef.current.delete(folderIdToRestore)
          FOLDER_RESTORE_LOCKS.delete(folderIdToRestore)
          setTerminalRestoreInProgress(folderIdToRestore, false, restoreOwnerId)
          const idx = RESTORE_CALL_STACK.indexOf(callId)
          if (idx > -1) RESTORE_CALL_STACK.splice(idx, 1)
        } else if (cancelled) {
          debugLog('useTerminalRestore', `CLEANUP CANCELLED [${callId}]`, {
            folderId: folderIdToRestore
          })
          isRestoringRef.current.delete(folderIdToRestore)
          FOLDER_RESTORE_LOCKS.delete(folderIdToRestore)
          setTerminalRestoreInProgress(folderIdToRestore, false, restoreOwnerId)
        }
      }
    }

    restoreTerminals()

    // CRITICAL: Cleanup function to handle folder switching mid-restore
    // Capture folderId at effect run time to avoid stale closure in cleanup
    const folderIdForCleanup = activeFolderId
    return () => {
      // Signal cancellation to the async function
      cancelRestore()

      // If this effect is being cleaned up (folder changed), remove the call from stack
      const idx = RESTORE_CALL_STACK.indexOf(callId)
      if (idx > -1) RESTORE_CALL_STACK.splice(idx, 1)

      // FIX #5: Also clean up the restoring flag for this folder on cleanup
      // eslint-disable-next-line react-hooks/exhaustive-deps -- Ref access in cleanup is intentional
      isRestoringRef.current.delete(folderIdForCleanup)
      FOLDER_RESTORE_LOCKS.delete(folderIdForCleanup)
      setTerminalRestoreInProgress(folderIdForCleanup, false, restoreOwnerId)
    }
  }, [activeFolderId])
}

/**
 * Select the appropriate terminal for a folder
 * Uses multiple matching strategies: ID match, then name match, then fallback
 */
function reconcilePersistedHistoryIntoLiveTerminals(
  liveFolderTerminals: TerminalRecord[],
  layout: PersistedTerminalLayout | null
): void {
  if (!layout) {
    return
  }

  const store = useTerminalStore.getState()
  const persistedById = new Map(layout.terminals.map((terminal) => [terminal.id, terminal]))

  const nextTerminals = store.terminals.map((terminal) => {
    const liveTerminal = liveFolderTerminals.find((candidate) => candidate.id === terminal.id)
    if (!liveTerminal) {
      return terminal
    }

    const persistedTerminal =
      persistedById.get(liveTerminal.id) ||
      layout.terminals.find(
        (candidate) =>
          candidate.name === liveTerminal.name &&
          candidate.shell === liveTerminal.shell &&
          candidate.cwd === liveTerminal.cwd
      )

    if (!persistedTerminal) {
      return terminal
    }

    return {
      ...terminal,
      pendingScrollback: terminal.pendingScrollback ?? persistedTerminal.scrollback,
      transcript: terminal.transcript ?? persistedTerminal.transcript
    }
  })

  store.setTerminals(nextTerminals)
}

function selectTerminalForFolder(
  existingTerminals: Array<{ id: string; name: string; folderId: string }>,
  layout: PersistedTerminalLayout | null
): string | null {
  if (existingTerminals.length === 0) {
    return null
  }

  let terminalIdToSelect: string | null = null

  if (layout?.activeTerminalId) {
    // Strategy 1: Direct ID match (terminals stayed in memory with same IDs)
    const directMatch = existingTerminals.find((t) => t.id === layout.activeTerminalId)
    if (directMatch) {
      terminalIdToSelect = directMatch.id
    } else {
      // Strategy 2: Match by name (IDs regenerated but names preserved)
      const persistedActive = layout.terminals.find((pt) => pt.id === layout.activeTerminalId)
      if (persistedActive) {
        const nameMatch = existingTerminals.find((t) => t.name === persistedActive.name)
        if (nameMatch) {
          terminalIdToSelect = nameMatch.id
        }
      }
    }
  }

  // Fallback: select first terminal for this folder
  if (!terminalIdToSelect) {
    terminalIdToSelect = existingTerminals[0].id
  }

  return terminalIdToSelect
}

/**
 * Restore terminals from persisted layout (only when no terminals exist in memory)
 */
interface RestoreExecutionResult {
  status: 'completed' | 'cancelled' | 'blocked' | 'failed'
  selectedTerminalId?: string
  restoredTerminalCount?: number
  path: 'live-pty' | 'persisted-replay' | 'default-terminal'
}

async function restoreFromLayout(
  folderId: string,
  layout: PersistedTerminalLayout,
  isCancelled: () => boolean
): Promise<RestoreExecutionResult> {
  const restoreId = `restore-${Math.random().toString(36).slice(2, 7)}`

  // FIX #2: Use proper lock acquire/release with owner tracking
  if (!acquireGlobalSpawnLock(restoreId)) {
    debugLog('restoreFromLayout', `BLOCKED [${restoreId}] Global spawn lock is active!`)
    return { status: 'blocked', path: 'persisted-replay' }
  }

  resetSpawnCallCount(restoreId)

  if (layout.terminals.length > MAX_SPAWN_LIMIT) {
    debugLog('restoreFromLayout', `BLOCKED [${restoreId}] Spawn limit exceeded`, {
      count: layout.terminals.length,
      limit: MAX_SPAWN_LIMIT
    })
    releaseGlobalSpawnLock(restoreId)
    return { status: 'failed', path: 'persisted-replay' }
  }

  try {
    if (isCancelled()) {
      debugLog('restoreFromLayout', `CANCELLED [${restoreId}] before restore`)
      return { status: 'cancelled', path: 'persisted-replay' }
    }

    const terminalStore = useTerminalStore.getState()
    const folderStore = useFolderStore.getState()
    const folder = folderStore.folders.find((p) => p.id === folderId)

    // Resolve folder env vars for spawn
    // TODO: Pass actual system env from backend for variable expansion
    const { env, hasFolderEnv } = resolveEnvForSpawn(folder?.envVars, {})

    debugLog('restoreFromLayout', `START [${restoreId}] ACQUIRING LOCK`, {
      folderId,
      terminalCount: layout.terminals.length,
      existingTerminalsCount: terminalStore.terminals.filter((t) => t.folderId === folderId)
        .length,
      allTerminalsCount: terminalStore.terminals.length,
      spawnCallCount: SPAWN_CALL_COUNT
    })

    // Create all terminals at once to avoid multiple re-renders
    const newTerminals: Array<{
      id: string
      name: string
      folderId: string
      shell: string
      cwd?: string
      output: never[]
      pendingScrollback?: string[]
      transcript?: string
      ptyId?: string
    }> = []

    // Map old IDs to new IDs for active terminal selection and pane remapping
    const idMap = new Map<string, string>()

    for (const persistedTerminal of layout.terminals) {
      if (isCancelled()) {
        await cleanupSpawnedPtys(newTerminals, restoreId, 'during restore loop')
        debugLog('restoreFromLayout', `CANCELLED [${restoreId}] during restore loop`)
        return { status: 'cancelled', path: 'persisted-replay' }
      }

      const terminalCallId = `${restoreId}-${persistedTerminal.name}-${Math.random().toString(36).slice(2, 5)}`
      SPAWN_TRACKER.set(terminalCallId, (SPAWN_TRACKER.get(terminalCallId) || 0) + 1)

      debugLog('restoreFromLayout', `Spawning terminal [${terminalCallId}]`, {
        name: persistedTerminal.name,
        shell: persistedTerminal.shell,
        cwd: persistedTerminal.cwd,
        spawnCount: SPAWN_TRACKER.get(terminalCallId)
      })

      const newId = Date.now().toString() + Math.random().toString(36).slice(2, 5)
      TERMINALS_PENDING_PTY_ASSIGNMENT.add(newId)

      try {
        const resolvedShell = await resolveShellToPath(persistedTerminal.shell)
        if (isCancelled()) {
          await cleanupSpawnedPtys(newTerminals, restoreId, 'after shell resolution')
          debugLog('restoreFromLayout', `CANCELLED [${terminalCallId}] after shell resolution`)
          return { status: 'cancelled', path: 'persisted-replay' }
        }

        const normalizedShell = normalizeShellForStartup(resolvedShell)
        const spawnResult = await terminalApi.spawn({
          shell: normalizedShell,
          cwd: persistedTerminal.cwd,
          ...(hasFolderEnv ? { env } : {})
        })

        debugLog('restoreFromLayout', `Spawn result [${terminalCallId}]`, {
          success: spawnResult.success,
          error: spawnResult.success ? undefined : spawnResult.error,
          ptyId: spawnResult.success ? spawnResult.data.id : 'FAILED'
        })

        if (!spawnResult.success) {
          debugLog('restoreFromLayout', `Spawn FAILED, skipping [${terminalCallId}]`)
          continue
        }

        if (isCancelled()) {
          debugLog('restoreFromLayout', `CANCELLED [${terminalCallId}] after spawn; killing PTY`, {
            ptyId: spawnResult.data.id
          })

          const killResult = await terminalApi.kill(spawnResult.data.id)
          if (!killResult.success) {
            console.error('Failed to kill cancelled restore PTY:', killResult.error)
          }
          continue
        }

        // FIX #6: Increment SPAWN_CALL_COUNT for each successful spawn in the loop
        SPAWN_CALL_COUNT++

        idMap.set(persistedTerminal.id, newId)
        newTerminals.push({
          id: newId,
          name: persistedTerminal.name,
          folderId,
          shell: normalizedShell,
          cwd: persistedTerminal.cwd,
          output: [],
          pendingScrollback: persistedTerminal.scrollback,
          transcript: persistedTerminal.transcript,
          ptyId: spawnResult.data.id
        })
      } finally {
        TERMINALS_PENDING_PTY_ASSIGNMENT.delete(newId)
      }
    }

    if (isCancelled()) {
      await cleanupSpawnedPtys(newTerminals, restoreId, 'before store mutation')
      debugLog('restoreFromLayout', `CANCELLED [${restoreId}] before store mutation`)
      return { status: 'cancelled', path: 'persisted-replay' }
    }

    if (newTerminals.length === 0) {
      debugLog(
        'restoreFromLayout',
        `NO TERMINALS RESTORED [${restoreId}] - falling back to default terminal`,
        {
          folderId,
          persistedCount: layout.terminals.length
        }
      )
      const fallbackResult = await createDefaultTerminal(folderId, isCancelled)
      return {
        ...fallbackResult,
        path: fallbackResult.path
      }
    }

    // Add all terminals at once
    const existingTerminals = terminalStore.terminals
    terminalStore.setTerminals([...existingTerminals, ...newTerminals])

    // Determine which terminal should be active
    let activeId = newTerminals[0]?.id || ''
    if (layout.activeTerminalId && idMap.has(layout.activeTerminalId)) {
      activeId = idMap.get(layout.activeTerminalId)!
    }

    // Select the active terminal
    if (activeId) {
      useTerminalPanelStore.getState().setActiveTab(folderId, activeId)
    }

    // CRITICAL: Get fresh state after mutations for accurate logging
    const freshTerminalStore = useTerminalStore.getState()

    debugLog('restoreFromLayout', `COMPLETE [${restoreId}]`, {
      terminalsCreated: newTerminals.length,
      totalTerminalsInStore: freshTerminalStore.terminals.length,
      terminalIds: freshTerminalStore.terminals.map((t) => ({ id: t.id, ptyId: t.ptyId })),
      spawnTrackerEntries: SPAWN_TRACKER.size,
      totalSpawnCalls: SPAWN_CALL_COUNT
    })

    return {
      status: 'completed',
      path: 'persisted-replay',
      selectedTerminalId: activeId || undefined,
      restoredTerminalCount: newTerminals.length
    }
  } finally {
    // FIX #2: Always release the global spawn lock
    releaseGlobalSpawnLock(restoreId)
    debugLog('restoreFromLayout', `RELEASED LOCK [${restoreId}]`, {
      totalSpawnCalls: SPAWN_CALL_COUNT
    })
  }
}

/**
 * Create a default terminal when no persisted data exists
 */
async function createDefaultTerminal(
  folderId: string,
  isCancelled: () => boolean
): Promise<RestoreExecutionResult> {
  const defaultId = `default-${Math.random().toString(36).slice(2, 7)}`

  // FIX #2: Use proper lock acquire/release with owner tracking
  if (!acquireGlobalSpawnLock(defaultId)) {
    debugLog('createDefaultTerminal', `BLOCKED [${defaultId}] Global spawn lock is active`)
    return { status: 'blocked', path: 'default-terminal' }
  }

  resetSpawnCallCount(defaultId)

  try {
    if (isCancelled()) {
      debugLog('createDefaultTerminal', `CANCELLED [${defaultId}] before restore`)
      return { status: 'cancelled', path: 'default-terminal' }
    }

    const terminalStore = useTerminalStore.getState()
    const folderStore = useFolderStore.getState()
    const appSettings = useAppSettingsStore.getState()

    debugLog('createDefaultTerminal', `START [${defaultId}] ACQUIRING LOCK`, {
      folderId,
      existingTerminals: terminalStore.terminals.filter((t) => t.folderId === folderId).length,
      spawnCallCount: SPAWN_CALL_COUNT
    })

    // CRITICAL: Double-check if folder already has terminals (including those just added)
    // This prevents race conditions where multiple createDefaultTerminal calls happen
    const existingTerminals = terminalStore.terminals.filter((t) => t.folderId === folderId)
    if (existingTerminals.length > 0) {
      debugLog('createDefaultTerminal', `SKIPPED [${defaultId}]: terminals already exist`, {
        count: existingTerminals.length,
        terminalIds: existingTerminals.map((t) => t.id)
      })
      useTerminalPanelStore.getState().setActiveTab(folderId, existingTerminals[0].id)
      return {
        status: 'completed',
        path: 'default-terminal',
        selectedTerminalId: existingTerminals[0].id,
        restoredTerminalCount: existingTerminals.length
      }
    }

    // CRITICAL: Also check if a spawn is already in progress for this folder
    // by checking if any terminal in the store is being restored
    const restoringTerminals = terminalStore.terminals.filter(
      (t) => !t.ptyId && t.folderId === folderId
    )
    if (restoringTerminals.length > 0) {
      debugLog('createDefaultTerminal', `SKIPPED [${defaultId}]: terminals already being created`, {
        count: restoringTerminals.length
      })
      return { status: 'blocked', path: 'default-terminal' }
    }

    // Get shell from fallback chain: folder -> app settings -> system default
    // Then resolve shell name to path for backward compatibility
    const folder = folderStore.folders.find((p) => p.id === folderId)
    const shellSetting = folder?.defaultShell || appSettings.settings.defaultShell || ''
    const resolvedShell = await resolveShellToPath(shellSetting)
    if (isCancelled()) {
      debugLog('createDefaultTerminal', `CANCELLED [${defaultId}] after shell resolution`)
      return { status: 'cancelled', path: 'default-terminal' }
    }

    const shell = normalizeShellForStartup(resolvedShell)

    // Resolve folder env vars for spawn
    // TODO: Pass actual system env from backend for variable expansion
    const { env, hasFolderEnv } = resolveEnvForSpawn(folder?.envVars, {})

    debugLog('createDefaultTerminal', `Spawning default terminal [${defaultId}]`, {
      shell,
      cwd: folder?.path
    })

    const spawnResult = await terminalApi.spawn({
      shell,
      cwd: folder?.path,
      ...(hasFolderEnv ? { env } : {})
    })

    debugLog('createDefaultTerminal', `Spawn result [${defaultId}]`, {
      success: spawnResult.success,
      error: spawnResult.success ? undefined : spawnResult.error,
      ptyId: spawnResult.success ? spawnResult.data.id : 'FAILED'
    })

    if (isCancelled()) {
      if (spawnResult.success) {
        debugLog('createDefaultTerminal', `CANCELLED [${defaultId}] after spawn; killing PTY`, {
          ptyId: spawnResult.data.id
        })

        const killResult = await terminalApi.kill(spawnResult.data.id)
        if (!killResult.success) {
          console.error('Failed to kill cancelled default terminal PTY:', killResult.error)
        }
      } else {
        debugLog('createDefaultTerminal', `CANCELLED [${defaultId}] after failed spawn`)
      }
      return { status: 'cancelled', path: 'default-terminal' }
    }

    if (!spawnResult.success) {
      debugLog('createDefaultTerminal', `Spawn FAILED [${defaultId}]`)
      return { status: 'failed', path: 'default-terminal' }
    }

    SPAWN_CALL_COUNT++

    // Create default terminal - addTerminal also sets it as active
    const newTerminal = terminalStore.addTerminal('Terminal 1', folderId, shell, folder?.path)
    terminalStore.setTerminalPtyId(newTerminal.id, spawnResult.data.id)

    // Explicitly select to ensure activeTerminalId is set correctly
    useTerminalPanelStore.getState().setActiveTab(folderId, newTerminal.id)

    // CRITICAL: Get fresh state after mutations for accurate logging
    const freshTerminalStore = useTerminalStore.getState()

    debugLog('createDefaultTerminal', `COMPLETE [${defaultId}]`, {
      terminalId: newTerminal.id,
      ptyId: spawnResult.data.id,
      totalTerminalsInStore: freshTerminalStore.terminals.length,
      totalSpawnCalls: SPAWN_CALL_COUNT
    })

    return {
      status: 'completed',
      path: 'default-terminal',
      selectedTerminalId: newTerminal.id,
      restoredTerminalCount: 1
    }
  } finally {
    // FIX #2: Always release the global spawn lock
    releaseGlobalSpawnLock(defaultId)
    debugLog('createDefaultTerminal', `RELEASED LOCK [${defaultId}]`, {
      totalSpawnCalls: SPAWN_CALL_COUNT
    })
  }
}
