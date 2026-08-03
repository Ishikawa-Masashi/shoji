import { useEffect, useRef } from 'react'
import { useEditorStore } from '@/stores/editor-store'
import { persistenceApi } from '@/lib/api'
import { useFileExplorerStore } from '@/stores/file-explorer-store'
import { useProjectStore } from '@/stores/project-store'
import {
  useWorkspaceStore,
  findPaneById,
  editorTabId,
  filerTabId,
  agentTabId,
  browserTabId
} from '@/stores/workspace-store'
import { useBrowserSessionStore } from '@/stores/browser-session-store'
import { useFilerStore } from '@/stores/filer-store'
import type { EditorFileState } from '@/stores/editor-store'
import type { PaneNode, SplitNode, PaneDirection } from '@/types/workspace.types'
import type { WorkspaceTab } from '@/stores/workspace-store'

interface PersistedEditorFile {
  filePath: string
  cursorPosition: { line: number; col: number }
  scrollTop: number
  viewMode: 'code' | 'markdown'
  isDirty: boolean
  draftContent?: string
  lastModified: number
}

// Serialized pane tree for persistence
interface PersistedEditorTabRef {
  type: 'editor'
  filePath: string
}

interface PersistedTerminalTabRef {
  type: 'terminal'
  terminalId: string
}

interface PersistedBrowserTabRef {
  type: 'browser'
  browserTabId: string
  url?: string
}

/** The filer's cwds are stored separately, so the tab only needs its identity. */
interface PersistedFilerTabRef {
  type: 'filer'
}

/** The transcript is stored separately, under `agent-chats/<projectId>`. */
interface PersistedAgentTabRef {
  type: 'agent'
  sessionId: string
}

type PersistedTabRef =
  | PersistedEditorTabRef
  | PersistedTerminalTabRef
  | PersistedBrowserTabRef
  | PersistedFilerTabRef
  | PersistedAgentTabRef

interface PersistedLeafNode {
  type: 'leaf'
  id: string
  tabs: PersistedTabRef[]
  activeTabId: string | null
}

interface PersistedSplitNode {
  type: 'split'
  id: string
  direction: PaneDirection
  children: PersistedPaneNode[]
  sizes: number[]
}

interface LegacyPersistedLeafNode {
  type: 'leaf'
  id: string
  editorFilePaths: string[]
  activeTabId: string | null
}

type PersistedPaneNode = PersistedLeafNode | PersistedSplitNode

type PersistedPaneNodeInput = PersistedPaneNode | LegacyPersistedLeafNode

interface PersistedEditorState {
  openFiles: PersistedEditorFile[]
  activeFilePath: string | null
  expandedDirs: string[]
  activeTabId: string | null
  // v2: pane layout
  paneLayout?: PersistedPaneNodeInput
  activePaneId?: string
  // Dual-pane filer working directories
  filerCwds?: { left: string; right: string }
}

function editorStateKey(projectId: string): string {
  return 'editor-state/' + projectId
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/')
}

function filterExpandedDirsByRoot(expandedDirs: string[], rootPath?: string): string[] {
  if (!rootPath) {
    return []
  }

  const normalizedRoot = normalizePath(rootPath)
  return expandedDirs
    .map((dir) => normalizePath(dir))
    .filter((dir) => dir === normalizedRoot || dir.startsWith(normalizedRoot + '/'))
}

// Serialize pane tree for persistence (editor and browser tabs)
function serializePaneTree(node: PaneNode): PersistedPaneNode {
  if (node.type === 'leaf') {
    const tabs: PersistedTabRef[] = node.tabs.flatMap((tab): PersistedTabRef[] => {
      if (tab.type === 'editor') {
        return [{ type: 'editor', filePath: tab.filePath }]
      }

      if (tab.type === 'browser') {
        const browserTab = useBrowserSessionStore.getState().tabs.get(tab.browserTabId)
        return [{ type: 'browser', browserTabId: tab.browserTabId, url: browserTab?.url }]
      }

      if (tab.type === 'filer') {
        return [{ type: 'filer' }]
      }

      if (tab.type === 'agent') {
        // Without this the conversation would be saved while its tab was not,
        // leaving a transcript nothing can reopen.
        return [{ type: 'agent', sessionId: tab.sessionId }]
      }

      // Diff tabs are views onto a working-tree state that will not necessarily
      // exist next session, so they are deliberately not persisted.
      return []
    })

    return {
      type: 'leaf',
      id: node.id,
      tabs,
      activeTabId: node.activeTabId
    }
  }

  return {
    type: 'split',
    id: node.id,
    direction: node.direction,
    children: node.children.map(serializePaneTree),
    sizes: node.sizes
  }
}

function sanitizePaneNode(node: PaneNode): PaneNode | null {
  if (node.type === 'leaf') {
    return node
  }

  // Track original indices to correctly map sizes after filtering
  const survivingEntries = node.children
    .map((child, originalIndex) => ({
      child: sanitizePaneNode(child),
      originalIndex
    }))
    .filter((entry): entry is { child: PaneNode; originalIndex: number } => entry.child !== null)

  if (survivingEntries.length === 0) {
    return null
  }

  if (survivingEntries.length === 1) {
    return survivingEntries[0].child
  }

  const rawSizes = node.sizes
  const validSizes = survivingEntries.map((entry) => {
    const value = rawSizes[entry.originalIndex]
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 1
  })
  const total = validSizes.reduce((sum, value) => sum + value, 0)

  return {
    ...node,
    children: survivingEntries.map((entry) => entry.child),
    sizes: validSizes.map((value) => (value / total) * 100)
  }
}

function normalizePaneTree(root: PaneNode): PaneNode {
  const normalized = sanitizePaneNode(root)
  if (normalized) {
    return normalized
  }

  return {
    type: 'leaf',
    id: crypto.randomUUID(),
    tabs: [],
    activeTabId: null
  }
}

/**
 * Drop persisted tabs that no longer have anything behind them. Terminals are
 * hosted by the terminal panel, so any terminal tab left in an older persisted
 * layout is discarded here.
 */
function reconcilePaneTabs(root: PaneNode, openFilePaths: Set<string>): PaneNode {
  const visit = (node: PaneNode): PaneNode => {
    if (node.type === 'leaf') {
      const validTabs = node.tabs.filter((tab) =>
        tab.type === 'editor' ? openFilePaths.has(tab.filePath) : true
      )

      let activeTabId = node.activeTabId
      if (activeTabId && !validTabs.some((tab) => tab.id === activeTabId)) {
        activeTabId = validTabs.length > 0 ? validTabs[0].id : null
      }

      return { ...node, tabs: validTabs, activeTabId }
    }

    return {
      ...node,
      children: node.children.map(visit)
    } as SplitNode
  }

  return normalizePaneTree(visit(root))
}

// Deserialize pane tree with full tab mapping
function deserializePaneTree(
  persisted: PersistedPaneNodeInput,
  projectId: string
): PaneNode {
  if (persisted.type === 'leaf') {
    const tabs: WorkspaceTab[] = ('tabs' in persisted ? persisted.tabs : []).flatMap(
      (tab): WorkspaceTab[] => {
        if (tab.type === 'editor') {
          return [
            {
              type: 'editor',
              id: editorTabId(tab.filePath),
              filePath: tab.filePath,
              // Restored tabs are pinned; preview is a within-session state
              preview: false
            }
          ]
        }

        if (tab.type === 'filer') {
          // The filer instance is keyed by project id, restored just below with
          // the cwds saved alongside this tree.
          return [{ type: 'filer', id: filerTabId(projectId), filerId: projectId }]
        }

        if (tab.type === 'agent') {
          return [
            { type: 'agent', id: agentTabId(tab.sessionId), sessionId: tab.sessionId }
          ]
        }

        if (tab.type === 'browser') {
          const bTabId = browserTabId(tab.browserTabId)
          // Restore browser session entry lazily
          useBrowserSessionStore.getState().createTab(tab.browserTabId, tab.url)
          return [
            {
              type: 'browser',
              id: bTabId,
              browserTabId: tab.browserTabId
            }
          ]
        }

        // Terminal tabs from older layouts no longer belong in panes
        return []
      }
    )

    // Backward-compatibility fallback for legacy pre-release shape.
    if (tabs.length === 0 && 'editorFilePaths' in persisted) {
      persisted.editorFilePaths.forEach((filePath) => {
        tabs.push({
          type: 'editor',
          id: editorTabId(filePath),
          filePath,
          preview: false
        })
      })
    }

    return {
      type: 'leaf',
      id: persisted.id,
      tabs,
      activeTabId: persisted.activeTabId
    }
  }

  return {
    type: 'split',
    id: persisted.id,
    direction: persisted.direction,
    children: persisted.children.map((child) => deserializePaneTree(child, projectId)),
    sizes: persisted.sizes
  }
}

export function useEditorPersistence(projectId: string): void {
  const isRestoringRef = useRef(false)
  const prevProjectIdRef = useRef('')
  const restoreRunIdRef = useRef(0)

  // Restore state when project changes
  useEffect(() => {
    if (!projectId || projectId === prevProjectIdRef.current) return
    const oldProjectId = prevProjectIdRef.current
    prevProjectIdRef.current = projectId

    const restoreRunId = ++restoreRunIdRef.current
    let cancelled = false
    const isStale = (): boolean => {
      return cancelled || restoreRunIdRef.current !== restoreRunId || prevProjectIdRef.current !== projectId
    }

    async function restore(): Promise<void> {
      isRestoringRef.current = true
      try {
        // Persist old project state before clearing
        if (oldProjectId) {
          persistState(oldProjectId)
        }

        // Clear editor files (in-memory state), but defer workspace pane reset
        // until we know the destination layout to avoid a flash of empty pane.
        useEditorStore.getState().clearAllFiles()

        // Read new project's persisted state
        const result = await persistenceApi.read<PersistedEditorState>(
          editorStateKey(projectId)
        )

        if (isStale()) {
          return
        }

        const rootPath = useProjectStore
          .getState()
          .projects.find((project) => project.id === projectId)?.path

        if (!result.success || !result.data) {
          // No persisted state — reset to single empty pane
          useWorkspaceStore.getState().resetLayout()
          if (rootPath) {
            // Initialize the filer at the project root
            void useFilerStore.getState().createFiler(projectId, rootPath)
          }
          return
        }

        const persisted = result.data

        // Restore expanded dirs for this project root
        const explorerStore = useFileExplorerStore.getState()

        const filteredExpandedDirs = filterExpandedDirsByRoot(persisted.expandedDirs, rootPath)
        explorerStore.setExpandedDirs(new Set(filteredExpandedDirs))

        // Restore the filer with its last working directories.
        // createFiler is a no-op when the instance already exists, so switching
        // back to a project keeps its in-memory cursor and marks.
        if (rootPath) {
          void useFilerStore.getState().createFiler(
            projectId,
            persisted.filerCwds?.left ?? rootPath,
            persisted.filerCwds?.right ?? rootPath
          )
        }

        // Restore open files
        const editorStore = useEditorStore.getState()
        for (const file of persisted.openFiles) {
          if (isStale()) {
            return
          }

          try {
            await editorStore.openFile(file.filePath)
            if (isStale()) {
              return
            }

            editorStore.updateCursorPosition(file.filePath, file.cursorPosition.line, file.cursorPosition.col)
            editorStore.updateScrollTop(file.filePath, file.scrollTop)
            if (file.viewMode !== 'code') {
              editorStore.setViewMode(file.filePath, file.viewMode)
            }
            if (file.isDirty && file.draftContent) {
              const freshEditorState = useEditorStore.getState()
              const currentState = freshEditorState.openFiles.get(file.filePath)
              if (currentState) {
                if (currentState.lastModified <= file.lastModified) {
                  editorStore.updateContent(file.filePath, file.draftContent)
                }
              }
            }
          } catch {
            // File may have been deleted since last session
          }
        }

        if (isStale()) {
          return
        }

        // Restore active file
        if (persisted.activeFilePath) {
          editorStore.setActiveFilePath(persisted.activeFilePath)
        }

        // Restore pane layout — single atomic setState replaces the old tree
        if (persisted.paneLayout) {
          const restoredTree = deserializePaneTree(persisted.paneLayout, projectId)
          const openFilePaths = new Set(useEditorStore.getState().openFiles.keys())
          const cleanTree = reconcilePaneTabs(restoredTree, openFilePaths)
          useWorkspaceStore.getState().loadProjectWorkspace(cleanTree, persisted.activePaneId)
        } else {
          // Legacy fallback: build a fresh layout with editor tabs
          useWorkspaceStore.getState().resetLayout()
          const openFilePaths = Array.from(useEditorStore.getState().openFiles.keys())
          useWorkspaceStore.getState().syncEditorTabs(openFilePaths, persisted.activeTabId)
        }

        // Restore expanded directory tree after root initialization.
        await explorerStore.restoreExpandedDirs(filteredExpandedDirs)
        if (isStale()) {
          return
        }
      } finally {
        if (restoreRunIdRef.current === restoreRunId) {
          isRestoringRef.current = false
        }
      }
    }

    void restore()

    return () => {
      cancelled = true
    }
  }, [projectId])

  // Save state on changes (debounced) - coalesced across all store subscriptions
  useEffect(() => {
    if (!projectId) return

    let persistTimeoutId: ReturnType<typeof setTimeout> | null = null

    const schedulePersist = (): void => {
      if (isRestoringRef.current) return
      if (persistTimeoutId) clearTimeout(persistTimeoutId)
      persistTimeoutId = setTimeout(() => {
        persistState(projectId)
      }, 500)
    }

    const unsubEditor = useEditorStore.subscribe(schedulePersist)
    const unsubExplorer = useFileExplorerStore.subscribe((state, prevState) => {
      if (state.expandedDirs !== prevState.expandedDirs) {
        schedulePersist()
      }
    })
    const unsubWorkspace = useWorkspaceStore.subscribe(schedulePersist)
    const unsubBrowserSessions = useBrowserSessionStore.subscribe((state, prevState) => {
      if (state.tabs !== prevState.tabs) {
        schedulePersist()
      }
    })
    const unsubFilers = useFilerStore.subscribe((state, prevState) => {
      if (state.filers === prevState.filers) return
      // Only the cwds are persisted — skip cursor/mark/sort-only mutations so
      // keyboard navigation doesn't keep re-arming the persistence debounce.
      const next = state.filers.get(projectId)
      const prev = prevState.filers.get(projectId)
      if (next?.left.cwd !== prev?.left.cwd || next?.right.cwd !== prev?.right.cwd) {
        schedulePersist()
      }
    })

    return () => {
      unsubEditor()
      unsubExplorer()
      unsubWorkspace()
      unsubBrowserSessions()
      unsubFilers()
      if (persistTimeoutId) clearTimeout(persistTimeoutId)
    }
  }, [projectId])
}

export function persistState(projectId: string): void {
  const editorState = useEditorStore.getState()
  const explorerState = useFileExplorerStore.getState()
  const workspaceState = useWorkspaceStore.getState()

  const openFiles: PersistedEditorFile[] = []
  editorState.openFiles.forEach((file: EditorFileState) => {
    const persisted: PersistedEditorFile = {
      filePath: file.filePath,
      cursorPosition: file.cursorPosition,
      scrollTop: file.scrollTop,
      viewMode: file.viewMode,
      isDirty: file.isDirty,
      lastModified: file.lastModified
    }
    if (file.isDirty) {
      persisted.draftContent = file.content
    }
    openFiles.push(persisted)
  })

  const expandedDirs = Array.from(explorerState.expandedDirs)

  const data: PersistedEditorState = {
    openFiles,
    activeFilePath: editorState.activeFilePath,
    expandedDirs,
    activeTabId: (() => {
      const pane = findPaneById(workspaceState.root, workspaceState.activePaneId)
      return pane && pane.type === 'leaf' ? pane.activeTabId : null
    })(),
    paneLayout: serializePaneTree(workspaceState.root),
    activePaneId: workspaceState.activePaneId
  }

  // The filer instance is keyed by project id
  const filer = useFilerStore.getState().filers.get(projectId)
  if (filer) {
    data.filerCwds = { left: filer.left.cwd, right: filer.right.cwd }
  }

  persistenceApi.writeDebounced(editorStateKey(projectId), data)
}
