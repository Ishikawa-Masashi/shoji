import { create } from 'zustand'
import { useShallow } from 'zustand/shallow'
import type { DirectoryEntry } from '@shared/types/filesystem.types'
import { filesystemApi } from '@/lib/api'

function normalizePath(p: string): string {
  const normalized = p.replace(/\\/g, '/')
  // Keep root ('/' or drive root like 'C:/') intact, otherwise strip trailing slash
  if (normalized.length > 1 && normalized.endsWith('/') && !/^[A-Za-z]:\/$/.test(normalized)) {
    return normalized.slice(0, -1)
  }
  return normalized
}

export function getParentPath(path: string): string | null {
  const normalized = normalizePath(path)
  if (normalized === '/' || /^[A-Za-z]:\/?$/.test(normalized)) return null
  const lastSlash = normalized.lastIndexOf('/')
  if (lastSlash < 0) return null
  if (lastSlash === 0) return '/'
  const parent = normalized.slice(0, lastSlash)
  // 'C:' -> 'C:/'
  if (/^[A-Za-z]:$/.test(parent)) return `${parent}/`
  return parent
}

/** Trailing path segment, e.g. '/a/b' -> 'b'. Returns '/' for a root path. */
export function basename(path: string): string {
  return normalizePath(path).split('/').filter(Boolean).pop() ?? '/'
}

export type FilerSide = 'left' | 'right'
export type FilerSortKey = 'name' | 'size' | 'modifiedAt'
export type FilerSortOrder = 'asc' | 'desc'
export type FilerViewMode = 'list' | 'tree' | 'column'

/** Column view cycles list -> tree -> column -> list */
const VIEW_MODE_CYCLE: FilerViewMode[] = ['list', 'tree', 'column']

export function nextViewMode(mode: FilerViewMode): FilerViewMode {
  return VIEW_MODE_CYCLE[(VIEW_MODE_CYCLE.indexOf(mode) + 1) % VIEW_MODE_CYCLE.length]
}

/** Upper bound on a pane's navigation history — old entries drop off the front */
const HISTORY_LIMIT = 100

export interface FilerPaneState {
  cwd: string
  /** Visited directories, oldest first. Always contains the current cwd. */
  history: string[]
  /** Position of the current cwd within `history` */
  historyIndex: number
  entries: DirectoryEntry[]
  cursorIndex: number
  markedPaths: Set<string>
  sortKey: FilerSortKey
  sortOrder: FilerSortOrder
  loading: boolean
  error: string | null
  viewMode: FilerViewMode
  /** Tree view: directories expanded under the cwd */
  expandedDirs: Set<string>
  /** Tree view: loaded children per expanded directory */
  treeContents: Map<string, DirectoryEntry[]>
  /** Column view: the cwd's parent, or null at the filesystem root */
  parentPath: string | null
  /** Column view: listing of parentPath */
  parentEntries: DirectoryEntry[]
  /** Column view: directory under the cursor whose contents are previewed */
  previewPath: string | null
  /** Column view: listing of previewPath, null when the cursor is not on a directory */
  previewEntries: DirectoryEntry[] | null
}

/** One visible row in a pane — depth > 0 only occurs in tree view */
export interface FilerVisibleRow {
  entry: DirectoryEntry
  depth: number
}

/**
 * Flatten a pane's listing into the rows currently visible.
 * List and column views: the cwd entries. Tree view: expanded directories
 * inlined depth-first beneath their parents. In column view these rows are the
 * middle column only — the parent and preview columns are not cursorable.
 * Cursor and marks operate on this order.
 */
export function getVisibleRows(pane: FilerPaneState): FilerVisibleRow[] {
  if (pane.viewMode !== 'tree') {
    return pane.entries.map((entry) => ({ entry, depth: 0 }))
  }

  const rows: FilerVisibleRow[] = []
  const walk = (entries: DirectoryEntry[], depth: number): void => {
    for (const entry of entries) {
      rows.push({ entry, depth })
      if (entry.type === 'directory' && pane.expandedDirs.has(entry.path)) {
        const children = pane.treeContents.get(entry.path)
        if (children) walk(children, depth + 1)
      }
    }
  }
  walk(pane.entries, 0)
  return rows
}

/**
 * Number of visible rows, without materializing them. Cursor movement runs on
 * every keypress and only needs the count.
 */
export function getVisibleRowCount(pane: FilerPaneState): number {
  return pane.viewMode === 'tree' ? getVisibleRows(pane).length : pane.entries.length
}

/**
 * Index of the row that encloses the one at `index` — the nearest preceding row
 * at a shallower depth. Returns -1 at the top level or when out of range.
 */
export function findParentRowIndex(rows: FilerVisibleRow[], index: number): number {
  const depth = rows[index]?.depth
  if (depth === undefined || depth === 0) return -1
  for (let i = index - 1; i >= 0; i--) {
    if (rows[i].depth < depth) return i
  }
  return -1
}

/**
 * Keep the cursor on the entry it was on before a pane was rebuilt, falling back
 * to `fallbackPath` (then to the top) when that entry is no longer visible.
 */
function restoreCursor(
  previous: FilerPaneState,
  next: FilerPaneState,
  fallbackPath?: string
): FilerPaneState {
  const cursorPath = getVisibleRows(previous)[previous.cursorIndex]?.entry.path
  const rows = getVisibleRows(next)
  const targetIndex = cursorPath ? rows.findIndex((row) => row.entry.path === cursorPath) : -1
  if (targetIndex >= 0) return { ...next, cursorIndex: targetIndex }

  const fallbackIndex = fallbackPath
    ? rows.findIndex((row) => row.entry.path === fallbackPath)
    : -1
  return { ...next, cursorIndex: Math.max(0, fallbackIndex) }
}

export interface FilerInstance {
  left: FilerPaneState
  right: FilerPaneState
  activeSide: FilerSide
}

export function otherSide(side: FilerSide): FilerSide {
  return side === 'left' ? 'right' : 'left'
}

export function sortFilerEntries(
  entries: DirectoryEntry[],
  sortKey: FilerSortKey,
  sortOrder: FilerSortOrder
): DirectoryEntry[] {
  const dir = sortOrder === 'asc' ? 1 : -1
  return [...entries].sort((a, b) => {
    // Directories always come before files regardless of sort settings
    if (a.type === 'directory' && b.type === 'file') return -1
    if (a.type === 'file' && b.type === 'directory') return 1

    let cmp = 0
    if (sortKey === 'size') {
      cmp = a.size - b.size
    } else if (sortKey === 'modifiedAt') {
      cmp = a.modifiedAt - b.modifiedAt
    }
    if (cmp === 0) {
      cmp = a.name.toLowerCase().localeCompare(b.name.toLowerCase())
    }
    return cmp * dir
  })
}

/** True when the pane has somewhere to go back to / forward to */
export function canGoBack(pane: FilerPaneState): boolean {
  return pane.historyIndex > 0
}

export function canGoForward(pane: FilerPaneState): boolean {
  return pane.historyIndex < pane.history.length - 1
}

function createPaneState(cwd: string): FilerPaneState {
  const normalized = normalizePath(cwd)
  return {
    cwd: normalized,
    history: [normalized],
    historyIndex: 0,
    entries: [],
    cursorIndex: 0,
    markedPaths: new Set<string>(),
    sortKey: 'name',
    sortOrder: 'asc',
    loading: false,
    error: null,
    viewMode: 'list',
    expandedDirs: new Set<string>(),
    treeContents: new Map<string, DirectoryEntry[]>(),
    parentPath: null,
    parentEntries: [],
    previewPath: null,
    previewEntries: null
  }
}

export interface FilerState {
  filers: Map<string, FilerInstance>
  isVisible: boolean

  setVisible: (visible: boolean) => void
  createFiler: (filerId: string, leftCwd: string, rightCwd?: string) => Promise<void>
  setActiveSide: (filerId: string, side: FilerSide) => void
  toggleActiveSide: (filerId: string) => void
  navigateTo: (filerId: string, side: FilerSide, path: string) => Promise<void>
  navigateUp: (filerId: string, side: FilerSide) => Promise<void>
  goBack: (filerId: string, side: FilerSide) => Promise<void>
  goForward: (filerId: string, side: FilerSide) => Promise<void>
  refreshPane: (filerId: string, side: FilerSide) => Promise<void>
  setCursor: (filerId: string, side: FilerSide, index: number) => void
  moveCursor: (filerId: string, side: FilerSide, delta: number) => void
  toggleMarkAtCursor: (filerId: string, side: FilerSide) => void
  clearMarks: (filerId: string, side: FilerSide) => void
  setSort: (filerId: string, side: FilerSide, key: FilerSortKey) => void
  syncOtherPane: (filerId: string) => Promise<void>
  toggleViewMode: (filerId: string, side: FilerSide) => void
  toggleTreeDir: (filerId: string, side: FilerSide, path: string) => Promise<void>
  syncColumns: (
    filerId: string,
    side: FilerSide,
    options?: { force?: boolean }
  ) => Promise<void>
}

function updateFiler(
  filers: Map<string, FilerInstance>,
  filerId: string,
  updater: (filer: FilerInstance) => FilerInstance
): Map<string, FilerInstance> {
  const filer = filers.get(filerId)
  if (!filer) return filers
  const newFilers = new Map(filers)
  newFilers.set(filerId, updater(filer))
  return newFilers
}

function updatePane(
  filers: Map<string, FilerInstance>,
  filerId: string,
  side: FilerSide,
  updater: (pane: FilerPaneState) => FilerPaneState
): Map<string, FilerInstance> {
  return updateFiler(filers, filerId, (filer) => ({
    ...filer,
    [side]: updater(filer[side])
  }))
}

function clampCursor(index: number, entryCount: number): number {
  if (entryCount === 0) return 0
  return Math.max(0, Math.min(index, entryCount - 1))
}

/**
 * History after a successful load of `path`. Landing on an explicit
 * `targetIndex` (back/forward) only moves the pointer; anything else pushes a
 * new entry, discarding the forward trail the way a browser does.
 */
function advanceHistory(
  pane: FilerPaneState,
  path: string,
  targetIndex?: number
): Pick<FilerPaneState, 'history' | 'historyIndex'> {
  if (targetIndex !== undefined) {
    return { history: pane.history, historyIndex: targetIndex }
  }
  // Re-reading the current directory (e.g. a failed navigation retried) is not
  // a new history entry
  if (pane.history[pane.historyIndex] === path) {
    return { history: pane.history, historyIndex: pane.historyIndex }
  }

  const history = [...pane.history.slice(0, pane.historyIndex + 1), path]
  const overflow = Math.max(0, history.length - HISTORY_LIMIT)
  const trimmed = overflow > 0 ? history.slice(overflow) : history
  return { history: trimmed, historyIndex: trimmed.length - 1 }
}

interface LoadDirectoryOptions {
  /** Entry to put the cursor on after loading, when it is still present */
  cursorTarget?: string
  /**
   * Move to an existing history position instead of pushing a new one —
   * this is what back/forward do, so they don't append to the trail they walk.
   */
  historyIndex?: number
}

export const useFilerStore = create<FilerState>((set, get) => {
  async function loadDirectory(
    filerId: string,
    side: FilerSide,
    path: string,
    options?: LoadDirectoryOptions
  ): Promise<void> {
    const normalized = normalizePath(path)
    set((state) => ({
      filers: updatePane(state.filers, filerId, side, (pane) => ({
        ...pane,
        loading: true,
        error: null
      }))
    }))

    let entries: DirectoryEntry[] | null = null
    let error: string | null = null
    try {
      const result = await filesystemApi.readDirectory(normalized)
      if (result.success) {
        entries = result.data
      } else {
        error = result.error
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to read directory'
    }

    set((state) => ({
      filers: updatePane(state.filers, filerId, side, (pane) => {
        if (entries === null) {
          // Keep the current listing so the user is not stranded on failure
          return { ...pane, loading: false, error }
        }
        const sorted = sortFilerEntries(entries, pane.sortKey, pane.sortOrder)
        const targetIndex = options?.cursorTarget
          ? sorted.findIndex((entry) => entry.path === options.cursorTarget)
          : -1
        const { history, historyIndex } = advanceHistory(pane, normalized, options?.historyIndex)
        return {
          ...pane,
          cwd: normalized,
          history,
          historyIndex,
          entries: sorted,
          cursorIndex: targetIndex >= 0 ? targetIndex : 0,
          markedPaths: new Set<string>(),
          loading: false,
          error: null,
          // Navigating to a new directory discards the old tree expansion
          expandedDirs: new Set<string>(),
          treeContents: new Map<string, DirectoryEntry[]>()
        }
      })
    }))
  }

  return {
    filers: new Map<string, FilerInstance>(),
    isVisible: false,

    setVisible: (visible: boolean): void => {
      set({ isVisible: visible })
    },

    createFiler: async (filerId: string, leftCwd: string, rightCwd?: string): Promise<void> => {
      if (get().filers.has(filerId)) return

      const left = createPaneState(leftCwd)
      const right = createPaneState(rightCwd ?? leftCwd)
      set((state) => {
        const newFilers = new Map(state.filers)
        newFilers.set(filerId, { left, right, activeSide: 'left' })
        return { filers: newFilers }
      })

      await Promise.all([
        loadDirectory(filerId, 'left', left.cwd),
        loadDirectory(filerId, 'right', right.cwd)
      ])
    },

    setActiveSide: (filerId: string, side: FilerSide): void => {
      set((state) => ({
        filers: updateFiler(state.filers, filerId, (filer) =>
          filer.activeSide === side ? filer : { ...filer, activeSide: side }
        )
      }))
    },

    toggleActiveSide: (filerId: string): void => {
      set((state) => ({
        filers: updateFiler(state.filers, filerId, (filer) => ({
          ...filer,
          activeSide: otherSide(filer.activeSide)
        }))
      }))
    },

    navigateTo: async (filerId: string, side: FilerSide, path: string): Promise<void> => {
      await loadDirectory(filerId, side, path)
    },

    navigateUp: async (filerId: string, side: FilerSide): Promise<void> => {
      const filer = get().filers.get(filerId)
      if (!filer) return
      const currentCwd = filer[side].cwd
      const parent = getParentPath(currentCwd)
      if (!parent) return
      // Place the cursor on the directory we came from (classic filer behavior)
      await loadDirectory(filerId, side, parent, { cursorTarget: currentCwd })
    },

    goBack: async (filerId: string, side: FilerSide): Promise<void> => {
      const pane = get().filers.get(filerId)?.[side]
      if (!pane || !canGoBack(pane)) return
      const targetIndex = pane.historyIndex - 1
      // When stepping back to a parent, land the cursor on where we were
      await loadDirectory(filerId, side, pane.history[targetIndex], {
        cursorTarget: pane.cwd,
        historyIndex: targetIndex
      })
    },

    goForward: async (filerId: string, side: FilerSide): Promise<void> => {
      const pane = get().filers.get(filerId)?.[side]
      if (!pane || !canGoForward(pane)) return
      const targetIndex = pane.historyIndex + 1
      await loadDirectory(filerId, side, pane.history[targetIndex], {
        historyIndex: targetIndex
      })
    },

    refreshPane: async (filerId: string, side: FilerSide): Promise<void> => {
      const filer = get().filers.get(filerId)
      if (!filer) return
      const pane = filer[side]
      const expandedPaths = Array.from(pane.expandedDirs)

      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (current) => ({
          ...current,
          loading: true,
          error: null
        }))
      }))

      // Re-read the cwd and every expanded directory in parallel; expansions
      // whose directory can no longer be read are silently dropped.
      const [rootResult, ...childResults] = await Promise.all([
        filesystemApi.readDirectory(pane.cwd).catch(() => null),
        ...expandedPaths.map((dir) => filesystemApi.readDirectory(dir).catch(() => null))
      ])

      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (current) => {
          if (!rootResult?.success) {
            return {
              ...current,
              loading: false,
              error: rootResult && !rootResult.success ? rootResult.error : 'Failed to read directory'
            }
          }

          const newExpanded = new Set<string>()
          const newContents = new Map<string, DirectoryEntry[]>()
          expandedPaths.forEach((dir, i) => {
            const result = childResults[i]
            if (result?.success) {
              newExpanded.add(dir)
              newContents.set(dir, sortFilerEntries(result.data, current.sortKey, current.sortOrder))
            }
          })

          const refreshed: FilerPaneState = {
            ...current,
            entries: sortFilerEntries(rootResult.data, current.sortKey, current.sortOrder),
            expandedDirs: newExpanded,
            treeContents: newContents,
            loading: false,
            error: null
          }
          return restoreCursor(pane, refreshed)
        })
      }))

      // The parent and preview listings are cached by path, so a refresh has to
      // force them — the paths themselves have not changed.
      if (get().filers.get(filerId)?.[side].viewMode === 'column') {
        await get().syncColumns(filerId, side, { force: true })
      }
    },

    setCursor: (filerId: string, side: FilerSide, index: number): void => {
      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (pane) => ({
          ...pane,
          cursorIndex: clampCursor(index, getVisibleRowCount(pane))
        }))
      }))
    },

    moveCursor: (filerId: string, side: FilerSide, delta: number): void => {
      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (pane) => ({
          ...pane,
          cursorIndex: clampCursor(pane.cursorIndex + delta, getVisibleRowCount(pane))
        }))
      }))
    },

    toggleMarkAtCursor: (filerId: string, side: FilerSide): void => {
      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (pane) => {
          const rows = getVisibleRows(pane)
          const entry = rows[pane.cursorIndex]?.entry
          if (!entry) return pane
          const newMarked = new Set(pane.markedPaths)
          if (newMarked.has(entry.path)) {
            newMarked.delete(entry.path)
          } else {
            newMarked.add(entry.path)
          }
          return {
            ...pane,
            markedPaths: newMarked,
            // Advance the cursor after marking (classic filer behavior)
            cursorIndex: clampCursor(pane.cursorIndex + 1, rows.length)
          }
        })
      }))
    },

    clearMarks: (filerId: string, side: FilerSide): void => {
      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (pane) =>
          pane.markedPaths.size === 0 ? pane : { ...pane, markedPaths: new Set<string>() }
        )
      }))
    },

    setSort: (filerId: string, side: FilerSide, key: FilerSortKey): void => {
      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (pane) => {
          const sortOrder: FilerSortOrder =
            pane.sortKey === key && pane.sortOrder === 'asc' ? 'desc' : 'asc'

          // Sorting applies at every level of the tree
          const newContents = new Map<string, DirectoryEntry[]>()
          pane.treeContents.forEach((children, dir) => {
            newContents.set(dir, sortFilerEntries(children, key, sortOrder))
          })

          const sorted: FilerPaneState = {
            ...pane,
            sortKey: key,
            sortOrder,
            entries: sortFilerEntries(pane.entries, key, sortOrder),
            treeContents: newContents
          }
          return restoreCursor(pane, sorted)
        })
      }))
    },

    syncOtherPane: async (filerId: string): Promise<void> => {
      const filer = get().filers.get(filerId)
      if (!filer) return
      const activeCwd = filer[filer.activeSide].cwd
      await loadDirectory(filerId, otherSide(filer.activeSide), activeCwd)
    },

    toggleViewMode: (filerId: string, side: FilerSide): void => {
      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (pane) =>
          // Keep the cursor on the same entry when it remains visible
          restoreCursor(pane, { ...pane, viewMode: nextViewMode(pane.viewMode) })
        )
      }))
    },

    toggleTreeDir: async (filerId: string, side: FilerSide, path: string): Promise<void> => {
      const normalized = normalizePath(path)
      const filer = get().filers.get(filerId)
      if (!filer) return
      const pane = filer[side]

      if (pane.expandedDirs.has(normalized)) {
        // Collapse this directory and any expanded descendants
        set((state) => ({
          filers: updatePane(state.filers, filerId, side, (current) => {
            const newExpanded = new Set<string>()
            const newContents = new Map(current.treeContents)
            newContents.delete(normalized)
            current.expandedDirs.forEach((dir) => {
              if (dir === normalized || dir.startsWith(`${normalized}/`)) {
                newContents.delete(dir)
              } else {
                newExpanded.add(dir)
              }
            })
            const collapsed: FilerPaneState = {
              ...current,
              expandedDirs: newExpanded,
              treeContents: newContents
            }
            // A cursor inside the collapsed subtree falls back to the directory itself
            return restoreCursor(current, collapsed, normalized)
          })
        }))
        return
      }

      // Expand: load the directory's children
      let children: DirectoryEntry[] | null = null
      try {
        const result = await filesystemApi.readDirectory(normalized)
        if (result.success) children = result.data
      } catch {
        // Leave the directory collapsed when it cannot be read
      }
      if (children === null) return
      const loadedChildren = children

      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (current) => {
          const newExpanded = new Set(current.expandedDirs)
          newExpanded.add(normalized)
          const newContents = new Map(current.treeContents)
          newContents.set(
            normalized,
            sortFilerEntries(loadedChildren, current.sortKey, current.sortOrder)
          )
          return { ...current, expandedDirs: newExpanded, treeContents: newContents }
        })
      }))
    },

    syncColumns: async (
      filerId: string,
      side: FilerSide,
      options?: { force?: boolean }
    ): Promise<void> => {
      const filer = get().filers.get(filerId)
      if (!filer) return
      const pane = filer[side]
      if (pane.viewMode !== 'column') return

      const parentPath = getParentPath(pane.cwd)
      const cursorEntry = getVisibleRows(pane)[pane.cursorIndex]?.entry
      // Only directories have contents to preview; files show metadata instead
      const previewPath = cursorEntry?.type === 'directory' ? cursorEntry.path : null

      // Both listings are cached by path; `force` re-reads them even when the
      // paths are unchanged, which is what a refresh needs.
      const needParent = options?.force || parentPath !== pane.parentPath
      const needPreview = options?.force || previewPath !== pane.previewPath
      if (!needParent && !needPreview) return

      const [parentResult, previewResult] = await Promise.all([
        needParent && parentPath
          ? filesystemApi.readDirectory(parentPath).catch(() => null)
          : null,
        needPreview && previewPath
          ? filesystemApi.readDirectory(previewPath).catch(() => null)
          : null
      ])

      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (current) => {
          // The pane may have navigated away while these reads were in flight
          if (current.cwd !== pane.cwd) return current
          const next = { ...current }

          if (needParent) {
            next.parentPath = parentPath
            next.parentEntries = parentResult?.success
              ? sortFilerEntries(parentResult.data, current.sortKey, current.sortOrder)
              : []
          }

          // Apply the preview only if the cursor still points at what we loaded,
          // so out-of-order responses from fast cursor movement cannot win
          const currentEntry = getVisibleRows(current)[current.cursorIndex]?.entry
          const currentPreviewTarget =
            currentEntry?.type === 'directory' ? currentEntry.path : null
          if (needPreview && currentPreviewTarget === previewPath) {
            next.previewPath = previewPath
            next.previewEntries = previewResult?.success
              ? sortFilerEntries(previewResult.data, current.sortKey, current.sortOrder)
              : null
          }

          return next
        })
      }))
    }
  }
})

// Selector hooks
export function useFilerInstance(filerId: string): FilerInstance | undefined {
  return useFilerStore((state) => state.filers.get(filerId))
}

export function useFilerVisible(): boolean {
  return useFilerStore((state) => state.isVisible)
}

export function useFilerActions(): Pick<
  FilerState,
  | 'createFiler'
  | 'setActiveSide'
  | 'toggleActiveSide'
  | 'navigateTo'
  | 'navigateUp'
  | 'goBack'
  | 'goForward'
  | 'refreshPane'
  | 'setCursor'
  | 'moveCursor'
  | 'toggleMarkAtCursor'
  | 'clearMarks'
  | 'setSort'
  | 'syncOtherPane'
  | 'toggleViewMode'
  | 'toggleTreeDir'
  | 'syncColumns'
> {
  return useFilerStore(
    useShallow((state) => ({
      createFiler: state.createFiler,
      setActiveSide: state.setActiveSide,
      toggleActiveSide: state.toggleActiveSide,
      navigateTo: state.navigateTo,
      navigateUp: state.navigateUp,
      goBack: state.goBack,
      goForward: state.goForward,
      refreshPane: state.refreshPane,
      setCursor: state.setCursor,
      moveCursor: state.moveCursor,
      toggleMarkAtCursor: state.toggleMarkAtCursor,
      clearMarks: state.clearMarks,
      setSort: state.setSort,
      syncOtherPane: state.syncOtherPane,
      toggleViewMode: state.toggleViewMode,
      toggleTreeDir: state.toggleTreeDir,
      syncColumns: state.syncColumns
    }))
  )
}
