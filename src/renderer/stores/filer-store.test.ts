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
  getParentPath,
  sortFilerEntries,
  otherSide
} from './filer-store'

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

  describe('removal', () => {
    it('removeFiler deletes the instance', async () => {
      await useFilerStore.getState().createFiler('f1', '/project')

      useFilerStore.getState().removeFiler('f1')

      expect(useFilerStore.getState().filers.has('f1')).toBe(false)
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
