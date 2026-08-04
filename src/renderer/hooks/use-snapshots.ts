import { useEffect, useCallback } from 'react'
import { useSnapshotActions, useSnapshots } from '@/stores/snapshot-store'
import { persistenceApi, terminalApi } from '@/lib/api'
import { useTerminalStore } from '@/stores/terminal-store'
import { useFolderStore } from '@/stores/folder-store'
import { getTerminal } from '@/utils/terminal-registry'
import { resolveEnvForSpawn } from '@/lib/env-parser'
import type { PersistedTerminal, PersistedSnapshot } from '../../shared/types/persistence.types'
import { DEFAULT_SCROLLBACK_LIMIT } from '../../shared/types/persistence.types'
import type { Snapshot } from '@/types/folder'

// Hook to load snapshots when folder changes
export function useSnapshotLoader(): void {
  const activeFolderId = useFolderStore((state) => state.activeFolderId)
  const { loadSnapshots } = useSnapshotActions()

  useEffect(() => {
    if (activeFolderId) {
      loadSnapshots(activeFolderId)
    }
  }, [activeFolderId, loadSnapshots])
}

// Hook to create a snapshot of current workspace
export function useCreateSnapshot(): (name: string, description?: string) => Promise<Snapshot> {
  const activeFolderId = useFolderStore((state) => state.activeFolderId)
  const terminals = useTerminalStore((state) => state.terminals)
  const activeTerminalId = useTerminalStore((state) => state.activeTerminalId)
  const { createSnapshot } = useSnapshotActions()

  return useCallback(
    async (name: string, description?: string): Promise<Snapshot> => {
      if (!activeFolderId) {
        throw new Error('No active folder')
      }

      // Get terminals for the active folder
      const folderTerminals = terminals.filter((t) => t.folderId === activeFolderId)

      // Serialize terminals for persistence
      const persistedTerminals: PersistedTerminal[] = folderTerminals.map((terminal) => {
        // Get scrollback from terminal registry if available
        const xtermInstance = getTerminal(terminal.id)
        let scrollback: string[] = []

        if (xtermInstance) {
          const buffer = xtermInstance.buffer.active
          const lines: string[] = []
          const lineCount = buffer.length
          // Use a reasonable limit for snapshots (1/10th of default to save space)
          const snapshotScrollbackLimit = Math.min(1000, DEFAULT_SCROLLBACK_LIMIT / 10)

          for (let i = Math.max(0, lineCount - snapshotScrollbackLimit); i < lineCount; i++) {
            const line = buffer.getLine(i)
            if (line) {
              lines.push(line.translateToString(true))
            }
          }
          scrollback = lines
        }

        return {
          id: terminal.id,
          name: terminal.name,
          shell: terminal.shell,
          cwd: terminal.cwd,
          scrollback
        }
      })

      return createSnapshot(
        name,
        description,
        activeFolderId,
        persistedTerminals,
        activeTerminalId || null
      )
    },
    [activeFolderId, terminals, activeTerminalId, createSnapshot]
  )
}

// Hook to restore workspace from a snapshot
export function useRestoreSnapshot(): (snapshotId: string) => Promise<void> {
  const activeFolderId = useFolderStore((state) => state.activeFolderId)
  const { getSnapshot } = useSnapshotActions()

  return useCallback(
    async (snapshotId: string): Promise<void> => {
      if (!activeFolderId) {
        throw new Error('No active folder')
      }

      // Get full snapshot data from persistence
      const snapshot = await getSnapshot(snapshotId)
      if (!snapshot) {
        throw new Error('Snapshot not found')
      }

      // Restore terminals from snapshot
      await restoreFromSnapshot(activeFolderId, snapshot)
    },
    [activeFolderId, getSnapshot]
  )
}

/**
 * Restore terminals from a persisted snapshot
 * Follows the pattern from use-terminal-restore.ts
 */
async function restoreFromSnapshot(folderId: string, snapshot: PersistedSnapshot): Promise<void> {
  const terminalStore = useTerminalStore.getState()
  const folderStore = useFolderStore.getState()
  const folder = folderStore.folders.find((p) => p.id === folderId)

  // Resolve folder env vars for spawn
  // TODO: Pass actual system env from backend for variable expansion
  const { env, hasFolderEnv } = resolveEnvForSpawn(folder?.envVars, {})

  // Close all existing terminals for this folder
  // CRITICAL: Kill PTYs before removing from store to prevent orphaned processes
  const existingTerminals = terminalStore.terminals.filter((t) => t.folderId === folderId)
  for (const terminal of existingTerminals) {
    if (terminal.ptyId) {
      try {
        await terminalApi.kill(terminal.ptyId)
      } catch {
        // Continue with close even if kill fails
      }
    }
    terminalStore.closeTerminal(terminal.id, folderId)
  }

  // Create terminals from snapshot and track the active one
  let activeCreatedId: string | null = null
  let firstCreatedId: string | null = null

  for (const persistedTerminal of snapshot.terminals) {
    const spawnResult = await terminalApi.spawn({
      shell: persistedTerminal.shell as 'powershell' | 'cmd' | 'bash' | 'zsh' | 'fish' | undefined,
      cwd: persistedTerminal.cwd,
      ...(hasFolderEnv ? { env } : {})
    })

    if (!spawnResult.success) {
      continue
    }

    const created = terminalStore.addTerminal(
      persistedTerminal.name,
      folderId,
      persistedTerminal.shell as 'powershell' | 'cmd' | 'bash' | 'zsh' | 'fish' | undefined,
      persistedTerminal.cwd,
      persistedTerminal.scrollback
    )
    terminalStore.setTerminalPtyId(created.id, spawnResult.data.id)

    if (!firstCreatedId) {
      firstCreatedId = created.id
    }

    // Track the terminal that should be active
    if (persistedTerminal.id === snapshot.activeTerminalId) {
      activeCreatedId = created.id
    }
  }

  // Set active terminal - use tracked ID from creation
  if (activeCreatedId) {
    terminalStore.selectTerminal(activeCreatedId)
  } else if (firstCreatedId) {
    // Fallback to first created terminal if no active terminal in snapshot
    terminalStore.selectTerminal(firstCreatedId)
  }
}

// Re-export for convenience
export { useSnapshots, useSnapshotActions, useSnapshotLoading } from '@/stores/snapshot-store'
