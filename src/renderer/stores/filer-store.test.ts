import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { DirectoryEntry } from '@shared/types/filesystem.types'

const mockEntries: DirectoryEntry[] = [
  { name: 'src', path: '/project/src', type: 'directory', extension: null, size: 0, modifiedAt: 3000 },
  { name: 'a.ts', path: '/project/a.ts', type: 'file', extension: '.ts', size: 300, modifiedAt: 2000 },
  { name: 'b.ts', path: '/project/b.ts', type: 'file', extension: '.ts', size: 100, modifiedAt: 1000 }
]

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    filesystem: {
      readDirectory: vi.fn()
    }
  }
}))

vi.mock('@/lib/api', () => ({
  filesystemApi: mockApi.filesystem
}))

import {
  useFilerStore,
  basename,
  canGoBack,
  canGoForward,
  findParentRowIndex,
  getParentPath,
  getVisibleRowCount,
  getVisibleRows,
  sortFilerEntries,
  otherSide
} from './filer-store'
import type { FilerPaneState } from './filer-store'

const srcChildren: DirectoryEntry[] = [
  { name: 'lib', path: '/project/src/lib', type: 'directory', extension: null, size: 0, modifiedAt: 500 },
  { name: 'x.ts', path: '/project/src/x.ts', type: 'file', extension: '.ts', size: 50, modifiedAt: 400 }
]

beforeEach(() => {
  mockApi.filesystem.readDirectory
    .mockReset()
    .mockResolvedValue({ success: true, data: mockEntries })

  useFilerStore.setState({ filers: new Map(), isVisible: false })
})

describe('getParentPath', () => {
  it('returns parent directory', () => {
    expect(getParentPath('/project/src')).toBe('/project')
  })

  it('returns root for first-level directory', () => {
    expect(getParentPath('/project')).toBe('/')
  })

  it('returns null at root', () => {
    expect(getParentPath('/')).toBeNull()
  })

  it('handles Windows drive roots', () => {
    expect(getParentPath('C:/Users')).toBe('C:/')
    expect(getParentPath('C:/')).toBeNull()
    expect(getParentPath('C:\\Users\\test')).toBe('C:/Users')
  })
})

describe('basename', () => {
  it('returns the trailing segment', () => {
    expect(basename('/project/src')).toBe('src')
    expect(basename('C:\\Users\\test')).toBe('test')
  })

  it('returns / for root paths', () => {
    expect(basename('/')).toBe('/')
  })
})

describe('findParentRowIndex', () => {
  const rows = [
    { entry: mockEntries[0], depth: 0 }, // src
    { entry: srcChildren[0], depth: 1 }, // src/lib
    { entry: srcChildren[1], depth: 2 }, // nested under lib
    { entry: mockEntries[1], depth: 0 }
  ]

  it('finds the nearest shallower row', () => {
    expect(findParentRowIndex(rows, 2)).toBe(1)
    expect(findParentRowIndex(rows, 1)).toBe(0)
  })

  it('returns -1 at the top level or out of range', () => {
    expect(findParentRowIndex(rows, 0)).toBe(-1)
    expect(findParentRowIndex(rows, 99)).toBe(-1)
  })
})

describe('sortFilerEntries', () => {
  it('keeps directories before files regardless of sort key', () => {
    const sorted = sortFilerEntries(mockEntries, 'size', 'desc')
    expect(sorted[0].name).toBe('src')
    expect(sorted[1].name).toBe('a.ts')
    expect(sorted[2].name).toBe('b.ts')
  })

  it('sorts by name ascending by default', () => {
    const sorted = sortFilerEntries(mockEntries, 'name', 'asc')
    expect(sorted.map((e) => e.name)).toEqual(['src', 'a.ts', 'b.ts'])
  })

  it('sorts files by size ascending', () => {
    const sorted = sortFilerEntries(mockEntries, 'size', 'asc')
    expect(sorted.map((e) => e.name)).toEqual(['src', 'b.ts', 'a.ts'])
  })

  it('sorts files by modifiedAt', () => {
    const sorted = sortFilerEntries(mockEntries, 'modifiedAt', 'desc')
    expect(sorted.map((e) => e.name)).toEqual(['src', 'a.ts', 'b.ts'])
  })
})

describe('otherSide', () => {
  it('flips sides', () => {
    expect(otherSide('left')).toBe('right')
    expect(otherSide('right')).toBe('left')
  })
})

describe('filer-store', () => {
  describe('createFiler', () => {
    it('creates a filer with both panes loaded', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      const filer = useFilerStore.getState().filers.get('f1')
      expect(filer).toBeDefined()
      expect(filer?.left.cwd).toBe('/project')
      expect(filer?.right.cwd).toBe('/project')
      expect(filer?.activeSide).toBe('left')
      expect(filer?.left.entries).toHaveLength(3)
      expect(filer?.right.entries).toHaveLength(3)
    })

    it('uses a distinct right cwd when provided', async () => {
      await useFilerStore.getState().createFiler('f1', '/project', '/other')

      const filer = useFilerStore.getState().filers.get('f1')
      expect(filer?.left.cwd).toBe('/project')
      expect(filer?.right.cwd).toBe('/other')
    })

    it('does not recreate an existing filer', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      const before = useFilerStore.getState().filers.get('f1')

      await useFilerStore.getState().createFiler('f1', '/elsewhere')

      expect(useFilerStore.getState().filers.get('f1')).toBe(before)
    })

    it('normalizes backslash paths', async () => {
      await useFilerStore.getState().createFiler('f1', 'C:\\Users\\test')

      expect(useFilerStore.getState().filers.get('f1')?.left.cwd).toBe('C:/Users/test')
    })

    it('records an error when the directory cannot be read', async () => {
      mockApi.filesystem.readDirectory.mockResolvedValue({
        success: false,
        error: 'Permission denied',
        code: 'EACCES'
      })

      await useFilerStore.getState().createFiler('f1', '/project')

      const filer = useFilerStore.getState().filers.get('f1')
      expect(filer?.left.error).toBe('Permission denied')
      expect(filer?.left.loading).toBe(false)
    })
  })

  describe('navigation', () => {
    it('navigateTo replaces cwd, entries, and clears marks', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().setCursor('f1', 'left', 2)
      useFilerStore.getState().toggleMarkAtCursor('f1', 'left')

      await useFilerStore.getState().navigateTo('f1', 'left', '/project/src')

      const pane = useFilerStore.getState().filers.get('f1')?.left
      expect(pane?.cwd).toBe('/project/src')
      expect(pane?.cursorIndex).toBe(0)
      expect(pane?.markedPaths.size).toBe(0)
    })

    it('keeps the previous listing when navigation fails', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      mockApi.filesystem.readDirectory.mockResolvedValue({
        success: false,
        error: 'Not found',
        code: 'ENOENT'
      })

      await useFilerStore.getState().navigateTo('f1', 'left', '/missing')

      const pane = useFilerStore.getState().filers.get('f1')?.left
      expect(pane?.cwd).toBe('/project')
      expect(pane?.entries).toHaveLength(3)
      expect(pane?.error).toBe('Not found')
    })

    it('navigateUp places the cursor on the directory we came from', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      const srcEntries: DirectoryEntry[] = [
        { name: 'x.ts', path: '/project/src/x.ts', type: 'file', extension: '.ts', size: 1, modifiedAt: 1 }
      ]
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcEntries })
      await useFilerStore.getState().navigateTo('f1', 'left', '/project/src')

      await useFilerStore.getState().navigateUp('f1', 'left')

      const pane = useFilerStore.getState().filers.get('f1')?.left
      expect(pane?.cwd).toBe('/project')
      // '/project/src' is the first entry after dirs-first name sort
      expect(pane?.entries[pane.cursorIndex]?.path).toBe('/project/src')
    })

    it('navigateUp does nothing at filesystem root', async () => {
      await useFilerStore.getState().createFiler('f1', '/')

      await useFilerStore.getState().navigateUp('f1', 'left')

      expect(useFilerStore.getState().filers.get('f1')?.left.cwd).toBe('/')
    })
  })

  describe('history', () => {
    const leftPane = (): FilerPaneState => useFilerStore.getState().filers.get('f1')!.left

    it('starts at the initial cwd with nowhere to go', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      expect(leftPane().history).toEqual(['/project'])
      expect(canGoBack(leftPane())).toBe(false)
      expect(canGoForward(leftPane())).toBe(false)
    })

    it('goBack returns to the previous directory', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      await useFilerStore.getState().navigateTo('f1', 'left', '/project/src')

      expect(canGoBack(leftPane())).toBe(true)
      await useFilerStore.getState().goBack('f1', 'left')

      expect(leftPane().cwd).toBe('/project')
      expect(canGoBack(leftPane())).toBe(false)
      expect(canGoForward(leftPane())).toBe(true)
    })

    it('goBack places the cursor on the directory we came from', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      await useFilerStore.getState().navigateTo('f1', 'left', '/project/src')

      await useFilerStore.getState().goBack('f1', 'left')

      const pane = leftPane()
      expect(pane.entries[pane.cursorIndex]?.path).toBe('/project/src')
    })

    it('goForward replays a step undone by goBack', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      await useFilerStore.getState().navigateTo('f1', 'left', '/project/src')
      await useFilerStore.getState().goBack('f1', 'left')

      await useFilerStore.getState().goForward('f1', 'left')

      expect(leftPane().cwd).toBe('/project/src')
      expect(canGoForward(leftPane())).toBe(false)
      // Walking the trail must not append to it
      expect(leftPane().history).toEqual(['/project', '/project/src'])
    })

    it('navigating after goBack discards the forward trail', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      await useFilerStore.getState().navigateTo('f1', 'left', '/project/src')
      await useFilerStore.getState().goBack('f1', 'left')

      await useFilerStore.getState().navigateTo('f1', 'left', '/other')

      expect(leftPane().history).toEqual(['/project', '/other'])
      expect(canGoForward(leftPane())).toBe(false)
    })

    it('navigateUp records a history entry', async () => {
      await useFilerStore.getState().createFiler('f1', '/project/src')

      await useFilerStore.getState().navigateUp('f1', 'left')

      expect(leftPane().history).toEqual(['/project/src', '/project'])
    })

    it('does nothing at either end of the history', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      await useFilerStore.getState().goBack('f1', 'left')
      await useFilerStore.getState().goForward('f1', 'left')

      expect(leftPane().cwd).toBe('/project')
      expect(leftPane().historyIndex).toBe(0)
    })

    it('leaves the history untouched when a navigation fails', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      mockApi.filesystem.readDirectory.mockResolvedValue({
        success: false,
        error: 'Not found',
        code: 'ENOENT'
      })

      await useFilerStore.getState().navigateTo('f1', 'left', '/missing')

      expect(leftPane().history).toEqual(['/project'])
      expect(canGoBack(leftPane())).toBe(false)
    })

    it('re-entering the current directory does not add a duplicate entry', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      await useFilerStore.getState().navigateTo('f1', 'left', '/project')

      expect(leftPane().history).toEqual(['/project'])
    })

    it('keeps each pane on its own history', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      await useFilerStore.getState().navigateTo('f1', 'left', '/project/src')

      expect(canGoBack(useFilerStore.getState().filers.get('f1')!.right)).toBe(false)
    })
  })

  describe('cursor and marks', () => {
    it('moveCursor clamps within entry bounds', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      useFilerStore.getState().moveCursor('f1', 'left', 10)
      expect(useFilerStore.getState().filers.get('f1')?.left.cursorIndex).toBe(2)

      useFilerStore.getState().moveCursor('f1', 'left', -10)
      expect(useFilerStore.getState().filers.get('f1')?.left.cursorIndex).toBe(0)
    })

    it('toggleMarkAtCursor marks the entry and advances the cursor', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      useFilerStore.getState().toggleMarkAtCursor('f1', 'left')

      const pane = useFilerStore.getState().filers.get('f1')?.left
      expect(pane?.markedPaths.has('/project/src')).toBe(true)
      expect(pane?.cursorIndex).toBe(1)
    })

    it('toggleMarkAtCursor unmarks a marked entry', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      useFilerStore.getState().toggleMarkAtCursor('f1', 'left')
      useFilerStore.getState().setCursor('f1', 'left', 0)
      useFilerStore.getState().toggleMarkAtCursor('f1', 'left')

      expect(useFilerStore.getState().filers.get('f1')?.left.markedPaths.size).toBe(0)
    })

    it('clearMarks removes all marks', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleMarkAtCursor('f1', 'left')
      useFilerStore.getState().toggleMarkAtCursor('f1', 'left')

      useFilerStore.getState().clearMarks('f1', 'left')

      expect(useFilerStore.getState().filers.get('f1')?.left.markedPaths.size).toBe(0)
    })
  })

  describe('sorting', () => {
    it('setSort re-sorts entries and keeps the cursor on the same entry', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().setCursor('f1', 'left', 1) // a.ts

      useFilerStore.getState().setSort('f1', 'left', 'size')

      const pane = useFilerStore.getState().filers.get('f1')?.left
      expect(pane?.sortKey).toBe('size')
      expect(pane?.sortOrder).toBe('asc')
      expect(pane?.entries[pane.cursorIndex]?.name).toBe('a.ts')
    })

    it('setSort toggles order when the same key is selected twice', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      useFilerStore.getState().setSort('f1', 'left', 'size')
      useFilerStore.getState().setSort('f1', 'left', 'size')

      expect(useFilerStore.getState().filers.get('f1')?.left.sortOrder).toBe('desc')
    })
  })

  describe('pane sync', () => {
    it('toggleActiveSide switches the active side', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      useFilerStore.getState().toggleActiveSide('f1')
      expect(useFilerStore.getState().filers.get('f1')?.activeSide).toBe('right')

      useFilerStore.getState().toggleActiveSide('f1')
      expect(useFilerStore.getState().filers.get('f1')?.activeSide).toBe('left')
    })

    it('syncOtherPane loads the active cwd into the other pane', async () => {
      await useFilerStore.getState().createFiler('f1', '/project', '/other')

      await useFilerStore.getState().syncOtherPane('f1')

      expect(useFilerStore.getState().filers.get('f1')?.right.cwd).toBe('/project')
    })
  })

  describe('tree view', () => {
    it('toggleViewMode cycles list -> tree -> column -> list', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      useFilerStore.getState().toggleViewMode('f1', 'left')
      expect(useFilerStore.getState().filers.get('f1')?.left.viewMode).toBe('tree')

      useFilerStore.getState().toggleViewMode('f1', 'left')
      expect(useFilerStore.getState().filers.get('f1')?.left.viewMode).toBe('column')

      useFilerStore.getState().toggleViewMode('f1', 'left')
      expect(useFilerStore.getState().filers.get('f1')?.left.viewMode).toBe('list')
    })

    it('toggleTreeDir expands a directory and inlines its children', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcChildren })

      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.expandedDirs.has('/project/src')).toBe(true)
      const rows = getVisibleRows(pane)
      expect(rows.map((row) => row.entry.path)).toEqual([
        '/project/src',
        '/project/src/lib',
        '/project/src/x.ts',
        '/project/a.ts',
        '/project/b.ts'
      ])
      expect(rows[1].depth).toBe(1)
      expect(rows[3].depth).toBe(0)
    })

    it('toggleTreeDir collapses an expanded directory and its descendants', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcChildren })
      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: [] })
      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src/lib')

      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.expandedDirs.size).toBe(0)
      expect(pane.treeContents.size).toBe(0)
      expect(getVisibleRows(pane)).toHaveLength(3)
    })

    it('keeps the directory collapsed when its children cannot be read', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({
        success: false,
        error: 'Permission denied',
        code: 'EACCES'
      })

      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.expandedDirs.size).toBe(0)
    })

    it('cursor moves across the flattened tree rows', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcChildren })
      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')

      useFilerStore.getState().moveCursor('f1', 'left', 100)

      // 5 visible rows after expansion — cursor clamps to the last one
      expect(useFilerStore.getState().filers.get('f1')?.left.cursorIndex).toBe(4)
    })

    it('marks entries at the cursor inside an expanded directory', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcChildren })
      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')
      useFilerStore.getState().setCursor('f1', 'left', 2) // /project/src/x.ts

      useFilerStore.getState().toggleMarkAtCursor('f1', 'left')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.markedPaths.has('/project/src/x.ts')).toBe(true)
    })

    it('collapsing moves a cursor inside the subtree onto the directory', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcChildren })
      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')
      useFilerStore.getState().setCursor('f1', 'left', 2) // inside the subtree

      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(getVisibleRows(pane)[pane.cursorIndex]?.entry.path).toBe('/project/src')
    })

    it('navigateTo clears tree expansion state', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcChildren })
      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')

      await useFilerStore.getState().navigateTo('f1', 'left', '/project/src')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.expandedDirs.size).toBe(0)
      expect(pane.treeContents.size).toBe(0)
      expect(pane.viewMode).toBe('tree') // view mode itself is preserved
    })

    it('setSort re-sorts expanded children as well', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcChildren })
      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')

      // Re-selecting the active sort key toggles the direction
      useFilerStore.getState().setSort('f1', 'left', 'name')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      const children = pane.treeContents.get('/project/src')
      // Directories still first, files sorted descending by name
      expect(children?.map((entry) => entry.name)).toEqual(['lib', 'x.ts'])
      expect(pane.sortOrder).toBe('desc')
    })

    it('refreshPane reloads expanded directories and keeps expansion', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcChildren })
      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')

      // The refresh re-reads every expanded directory, so '/project/src' must
      // keep returning its own children — serving it the cwd listing would make
      // it contain itself and send getVisibleRows into infinite recursion.
      mockApi.filesystem.readDirectory.mockImplementation((path: string) =>
        Promise.resolve({
          success: true,
          data: path === '/project/src' ? srcChildren : mockEntries
        })
      )
      await useFilerStore.getState().refreshPane('f1', 'left')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.expandedDirs.has('/project/src')).toBe(true)
      expect(pane.treeContents.get('/project/src')).toHaveLength(2)
    })

    it('refreshPane drops expansions whose directory can no longer be read', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: srcChildren })
      await useFilerStore.getState().toggleTreeDir('f1', 'left', '/project/src')

      mockApi.filesystem.readDirectory.mockImplementation((path: string) =>
        path === '/project/src'
          ? Promise.resolve({ success: false, error: 'Not found', code: 'ENOENT' })
          : Promise.resolve({ success: true, data: mockEntries })
      )
      await useFilerStore.getState().refreshPane('f1', 'left')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.expandedDirs.size).toBe(0)
      expect(pane.error).toBeNull()
    })
  })

  describe('column view', () => {
    const parentEntries: DirectoryEntry[] = [
      { name: 'project', path: '/project', type: 'directory', extension: null, size: 0, modifiedAt: 100 },
      { name: 'other', path: '/other', type: 'directory', extension: null, size: 0, modifiedAt: 200 }
    ]

    /** Serve each directory its own listing so the three columns are distinguishable */
    function mockTree(): void {
      mockApi.filesystem.readDirectory.mockImplementation((path: string) => {
        if (path === '/') return Promise.resolve({ success: true, data: parentEntries })
        if (path === '/project/src') return Promise.resolve({ success: true, data: srcChildren })
        return Promise.resolve({ success: true, data: mockEntries })
      })
    }

    /** Put the left pane of 'f1' into column view at /project */
    async function setupColumnPane(): Promise<void> {
      mockTree()
      await useFilerStore.getState().createFiler('f1', '/project')
      useFilerStore.getState().toggleViewMode('f1', 'left') // tree
      useFilerStore.getState().toggleViewMode('f1', 'left') // column
    }

    it('loads the parent listing and the cursor directory preview', async () => {
      await setupColumnPane()

      await useFilerStore.getState().syncColumns('f1', 'left')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.parentPath).toBe('/')
      expect(pane.parentEntries.map((entry) => entry.name)).toEqual(['other', 'project'])
      // Cursor starts on 'src', the first entry
      expect(pane.previewPath).toBe('/project/src')
      expect(pane.previewEntries?.map((entry) => entry.name)).toEqual(['lib', 'x.ts'])
    })

    it('clears the preview when the cursor moves onto a file', async () => {
      await setupColumnPane()
      await useFilerStore.getState().syncColumns('f1', 'left')

      useFilerStore.getState().moveCursor('f1', 'left', 1) // onto 'a.ts'
      await useFilerStore.getState().syncColumns('f1', 'left')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.previewPath).toBeNull()
      expect(pane.previewEntries).toBeNull()
    })

    it('is a no-op outside column view', async () => {
      mockTree()
      await useFilerStore.getState().createFiler('f1', '/project')

      await useFilerStore.getState().syncColumns('f1', 'left')

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(pane.parentPath).toBeNull()
      expect(pane.parentEntries).toEqual([])
    })

    it('leaves the parent listing alone when navigating between siblings', async () => {
      await setupColumnPane()
      await useFilerStore.getState().syncColumns('f1', 'left')
      const callsAfterFirstSync = mockApi.filesystem.readDirectory.mock.calls.length

      // '/project/src' shares the parent '/project' with nothing else here, but
      // re-syncing at the same cwd must not re-read the parent either
      await useFilerStore.getState().syncColumns('f1', 'left')

      expect(mockApi.filesystem.readDirectory.mock.calls.length).toBe(callsAfterFirstSync)
    })

    it('force re-reads both listings even though the paths are unchanged', async () => {
      await setupColumnPane()
      await useFilerStore.getState().syncColumns('f1', 'left')
      const callsAfterFirstSync = mockApi.filesystem.readDirectory.mock.calls.length

      await useFilerStore.getState().syncColumns('f1', 'left', { force: true })

      // One read for the parent, one for the preview
      expect(mockApi.filesystem.readDirectory.mock.calls.length).toBe(callsAfterFirstSync + 2)
    })

    it('getVisibleRowCount matches the row count without building them', async () => {
      await setupColumnPane()

      const pane = useFilerStore.getState().filers.get('f1')!.left
      expect(getVisibleRowCount(pane)).toBe(getVisibleRows(pane).length)
    })

    it('keeps the cursor entries cursorable in column view', async () => {
      await setupColumnPane()

      const pane = useFilerStore.getState().filers.get('f1')!.left
      // Column view cursors the middle column only — same rows as list view
      expect(getVisibleRows(pane).map((row) => row.entry.name)).toEqual([
        'src',
        'a.ts',
        'b.ts'
      ])
    })
  })

  describe('visibility', () => {
    it('setVisible toggles panel visibility', () => {
      useFilerStore.getState().setVisible(true)
      expect(useFilerStore.getState().isVisible).toBe(true)

      useFilerStore.getState().setVisible(false)
      expect(useFilerStore.getState().isVisible).toBe(false)
    })
  })
})
