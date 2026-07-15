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

export type FilerSide = 'left' | 'right'
export type FilerSortKey = 'name' | 'size' | 'modifiedAt'
export type FilerSortOrder = 'asc' | 'desc'

export interface FilerPaneState {
  cwd: string
  entries: DirectoryEntry[]
  cursorIndex: number
  markedPaths: Set<string>
  sortKey: FilerSortKey
  sortOrder: FilerSortOrder
  loading: boolean
  error: string | null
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

function createPaneState(cwd: string): FilerPaneState {
  return {
    cwd: normalizePath(cwd),
    entries: [],
    cursorIndex: 0,
    markedPaths: new Set<string>(),
    sortKey: 'name',
    sortOrder: 'asc',
    loading: false,
    error: null
  }
}

export interface FilerState {
  filers: Map<string, FilerInstance>
  isVisible: boolean

  setVisible: (visible: boolean) => void
  createFiler: (filerId: string, leftCwd: string, rightCwd?: string) => Promise<void>
  removeFiler: (filerId: string) => void
  setActiveSide: (filerId: string, side: FilerSide) => void
  toggleActiveSide: (filerId: string) => void
  navigateTo: (filerId: string, side: FilerSide, path: string) => Promise<void>
  navigateUp: (filerId: string, side: FilerSide) => Promise<void>
  refreshPane: (filerId: string, side: FilerSide) => Promise<void>
  setCursor: (filerId: string, side: FilerSide, index: number) => void
  moveCursor: (filerId: string, side: FilerSide, delta: number) => void
  toggleMarkAtCursor: (filerId: string, side: FilerSide) => void
  clearMarks: (filerId: string, side: FilerSide) => void
  setSort: (filerId: string, side: FilerSide, key: FilerSortKey) => void
  syncOtherPane: (filerId: string) => Promise<void>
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

export const useFilerStore = create<FilerState>((set, get) => {
  async function loadDirectory(
    filerId: string,
    side: FilerSide,
    path: string,
    cursorTarget?: string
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
        const targetIndex = cursorTarget
          ? sorted.findIndex((entry) => entry.path === cursorTarget)
          : -1
        return {
          ...pane,
          cwd: normalized,
          entries: sorted,
          cursorIndex: targetIndex >= 0 ? targetIndex : 0,
          markedPaths: new Set<string>(),
          loading: false,
          error: null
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

    removeFiler: (filerId: string): void => {
      set((state) => {
        if (!state.filers.has(filerId)) return state
        const newFilers = new Map(state.filers)
        newFilers.delete(filerId)
        return { filers: newFilers }
      })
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
      await loadDirectory(filerId, side, parent, currentCwd)
    },

    refreshPane: async (filerId: string, side: FilerSide): Promise<void> => {
      const filer = get().filers.get(filerId)
      if (!filer) return
      const pane = filer[side]
      const cursorEntry = pane.entries[pane.cursorIndex]
      await loadDirectory(filerId, side, pane.cwd, cursorEntry?.path)
    },

    setCursor: (filerId: string, side: FilerSide, index: number): void => {
      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (pane) => ({
          ...pane,
          cursorIndex: clampCursor(index, pane.entries.length)
        }))
      }))
    },

    moveCursor: (filerId: string, side: FilerSide, delta: number): void => {
      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (pane) => ({
          ...pane,
          cursorIndex: clampCursor(pane.cursorIndex + delta, pane.entries.length)
        }))
      }))
    },

    toggleMarkAtCursor: (filerId: string, side: FilerSide): void => {
      set((state) => ({
        filers: updatePane(state.filers, filerId, side, (pane) => {
          const entry = pane.entries[pane.cursorIndex]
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
            cursorIndex: clampCursor(pane.cursorIndex + 1, pane.entries.length)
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
          const cursorEntry = pane.entries[pane.cursorIndex]
          const sorted = sortFilerEntries(pane.entries, key, sortOrder)
          const cursorIndex = cursorEntry
            ? Math.max(0, sorted.findIndex((entry) => entry.path === cursorEntry.path))
            : 0
          return { ...pane, sortKey: key, sortOrder, entries: sorted, cursorIndex }
        })
      }))
    },

    syncOtherPane: async (filerId: string): Promise<void> => {
      const filer = get().filers.get(filerId)
      if (!filer) return
      const activeCwd = filer[filer.activeSide].cwd
      await loadDirectory(filerId, otherSide(filer.activeSide), activeCwd)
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
  | 'removeFiler'
  | 'setActiveSide'
  | 'toggleActiveSide'
  | 'navigateTo'
  | 'navigateUp'
  | 'refreshPane'
  | 'setCursor'
  | 'moveCursor'
  | 'toggleMarkAtCursor'
  | 'clearMarks'
  | 'setSort'
  | 'syncOtherPane'
> {
  return useFilerStore(
    useShallow((state) => ({
      createFiler: state.createFiler,
      removeFiler: state.removeFiler,
      setActiveSide: state.setActiveSide,
      toggleActiveSide: state.toggleActiveSide,
      navigateTo: state.navigateTo,
      navigateUp: state.navigateUp,
      refreshPane: state.refreshPane,
      setCursor: state.setCursor,
      moveCursor: state.moveCursor,
      toggleMarkAtCursor: state.toggleMarkAtCursor,
      clearMarks: state.clearMarks,
      setSort: state.setSort,
      syncOtherPane: state.syncOtherPane
    }))
  )
}
