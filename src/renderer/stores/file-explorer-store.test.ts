import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { DirectoryEntry } from '@shared/types/filesystem.types'

const mockEntries: DirectoryEntry[] = [
  { name: 'src', path: '/folder/src', type: 'directory', extension: null, size: 0, modifiedAt: 1000 },
  { name: 'index.ts', path: '/folder/index.ts', type: 'file', extension: '.ts', size: 100, modifiedAt: 1000 }
]

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    filesystem: {
      readDirectory: vi.fn(),
      watchDirectory: vi.fn(),
      unwatchDirectory: vi.fn()
    }
  }
}))

vi.mock('@/lib/api', () => ({
  filesystemApi: mockApi.filesystem
}))

import { useFileExplorerStore } from './file-explorer-store'

beforeEach(() => {
  mockApi.filesystem.readDirectory.mockReset().mockResolvedValue({ success: true, data: mockEntries })
  mockApi.filesystem.watchDirectory.mockReset().mockResolvedValue({ success: true })
  mockApi.filesystem.unwatchDirectory.mockReset().mockResolvedValue({ success: true })

  useFileExplorerStore.setState({
    rootPath: null,
    expandedDirs: new Set<string>(),
    directoryContents: new Map<string, DirectoryEntry[]>(),
    selectedPaths: new Set<string>(),
    lastClickedPath: null,
    clipboard: null,
    loadingDirs: new Set<string>(),
    rootLoadError: null
  })
})

describe('file-explorer-store', () => {
  describe('setRootPath', () => {
    it('should set root path and reset state', () => {
      const store = useFileExplorerStore.getState()
      store.setRootPath('/folder')

      const state = useFileExplorerStore.getState()
      expect(state.rootPath).toBe('/folder')
      expect(state.expandedDirs.size).toBe(0)
      expect(state.directoryContents.size).toBe(0)
      expect(state.selectedPaths.size).toBe(0)
      expect(state.rootLoadError).toBeNull()
    })

    it('should normalize backslashes in rootPath', () => {
      const store = useFileExplorerStore.getState()
      store.setRootPath('C:\\Users\\test\\folder')

      expect(useFileExplorerStore.getState().rootPath).toBe('C:/Users/test/folder')
    })

    it('should set rootPath to null', () => {
      const store = useFileExplorerStore.getState()
      store.setRootPath('/something')
      store.setRootPath(null)

      expect(useFileExplorerStore.getState().rootPath).toBeNull()
    })

    it('should unwatch previously expanded directories', () => {
      useFileExplorerStore.setState({
        expandedDirs: new Set(['/folder', '/folder/src'])
      })

      useFileExplorerStore.getState().setRootPath('/other')

      expect(mockApi.filesystem.unwatchDirectory).toHaveBeenCalledWith('/folder')
      expect(mockApi.filesystem.unwatchDirectory).toHaveBeenCalledWith('/folder/src')
    })
  })

  describe('toggleDirectory - expand', () => {
    it('should expand a directory and store its contents', async () => {
      await useFileExplorerStore.getState().toggleDirectory('/folder')

      const state = useFileExplorerStore.getState()
      expect(state.expandedDirs.has('/folder')).toBe(true)
      expect(state.directoryContents.get('/folder')).toEqual(mockEntries)
    })

    it('should call readDirectory and watchDirectory on expand', async () => {
      await useFileExplorerStore.getState().toggleDirectory('/folder')

      expect(mockApi.filesystem.readDirectory).toHaveBeenCalledWith('/folder')
      expect(mockApi.filesystem.watchDirectory).toHaveBeenCalledWith('/folder')
    })

    it('should normalize backslash paths on expand', async () => {
      await useFileExplorerStore.getState().toggleDirectory('C:\\Users\\folder')

      expect(mockApi.filesystem.readDirectory).toHaveBeenCalledWith('C:/Users/folder')
      expect(useFileExplorerStore.getState().expandedDirs.has('C:/Users/folder')).toBe(true)
    })

    it('should clear loadingDirs after expand completes', async () => {
      await useFileExplorerStore.getState().toggleDirectory('/folder')

      expect(useFileExplorerStore.getState().loadingDirs.size).toBe(0)
    })

    it('should clear loadingDirs even when readDirectory fails', async () => {
      mockApi.filesystem.readDirectory.mockRejectedValueOnce(new Error('fail'))

      try {
        await useFileExplorerStore.getState().toggleDirectory('/folder')
      } catch {
        // Expected to throw
      }

      expect(useFileExplorerStore.getState().loadingDirs.size).toBe(0)
    })

    it('should not expand if already loading', async () => {
      useFileExplorerStore.setState({
        loadingDirs: new Set(['/folder'])
      })

      await useFileExplorerStore.getState().toggleDirectory('/folder')

      expect(mockApi.filesystem.readDirectory).not.toHaveBeenCalled()
    })

    it('should not watch when readDirectory returns success: false', async () => {
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({
        success: false,
        error: 'denied',
        code: 'PATH_INVALID'
      })

      await useFileExplorerStore.getState().toggleDirectory('/folder')

      expect(mockApi.filesystem.watchDirectory).not.toHaveBeenCalled()
      expect(useFileExplorerStore.getState().expandedDirs.size).toBe(0)
    })

    it('should set rootLoadError for root failure when readDirectory returns success: false', async () => {
      useFileExplorerStore.getState().setRootPath('/folder')
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({
        success: false,
        error: 'denied',
        code: 'PATH_INVALID'
      })

      await useFileExplorerStore.getState().toggleDirectory('/folder')

      expect(useFileExplorerStore.getState().rootLoadError).toEqual({
        message: 'denied',
        code: 'PATH_INVALID'
      })
    })

    it('should set rootLoadError for root failure when readDirectory throws', async () => {
      useFileExplorerStore.getState().setRootPath('/folder')
      mockApi.filesystem.readDirectory.mockRejectedValueOnce(new Error('boom'))

      await useFileExplorerStore.getState().toggleDirectory('/folder')

      expect(useFileExplorerStore.getState().rootLoadError).toEqual({
        message: 'boom',
        code: 'UNKNOWN_ERROR'
      })
    })

    it('should clear rootLoadError after successful root reload', async () => {
      useFileExplorerStore.setState({
        rootPath: '/folder',
        rootLoadError: { message: 'failed', code: 'UNKNOWN_ERROR' }
      })

      await useFileExplorerStore.getState().toggleDirectory('/folder')

      expect(useFileExplorerStore.getState().rootLoadError).toBeNull()
      expect(useFileExplorerStore.getState().directoryContents.get('/folder')).toEqual(mockEntries)
    })
  })

  describe('toggleDirectory - collapse', () => {
    beforeEach(async () => {
      // Expand root and a child so we have nested state
      await useFileExplorerStore.getState().toggleDirectory('/folder')
      vi.clearAllMocks()

      // Manually add a child expanded dir
      const state = useFileExplorerStore.getState()
      const newExpanded = new Set(state.expandedDirs)
      newExpanded.add('/folder/src')
      const newContents = new Map(state.directoryContents)
      newContents.set('/folder/src', [])
      useFileExplorerStore.setState({
        expandedDirs: newExpanded,
        directoryContents: newContents
      })
    })

    it('should collapse a directory and remove its contents', async () => {
      await useFileExplorerStore.getState().toggleDirectory('/folder')

      const state = useFileExplorerStore.getState()
      expect(state.expandedDirs.has('/folder')).toBe(false)
      expect(state.directoryContents.has('/folder')).toBe(false)
    })

    it('should also collapse child directories', async () => {
      await useFileExplorerStore.getState().toggleDirectory('/folder')

      const state = useFileExplorerStore.getState()
      expect(state.expandedDirs.has('/folder/src')).toBe(false)
      expect(state.directoryContents.has('/folder/src')).toBe(false)
    })

    it('should unwatch collapsed directory and its children', async () => {
      await useFileExplorerStore.getState().toggleDirectory('/folder')

      expect(mockApi.filesystem.unwatchDirectory).toHaveBeenCalledWith('/folder')
      expect(mockApi.filesystem.unwatchDirectory).toHaveBeenCalledWith('/folder/src')
    })

    it('should match child directories with normalized paths on Windows', async () => {
      // Set up state with Windows-style paths (already normalized by store)
      useFileExplorerStore.setState({
        expandedDirs: new Set(['C:/Users/folder', 'C:/Users/folder/src']),
        directoryContents: new Map([
          ['C:/Users/folder', mockEntries],
          ['C:/Users/folder/src', []]
        ])
      })

      // Collapse using backslash path — should normalize and match children
      await useFileExplorerStore.getState().toggleDirectory('C:\\Users\\folder')

      const state = useFileExplorerStore.getState()
      expect(state.expandedDirs.has('C:/Users/folder')).toBe(false)
      expect(state.expandedDirs.has('C:/Users/folder/src')).toBe(false)
    })
  })

  describe('refreshDirectory', () => {
    it('should update contents for a directory', async () => {
      const newEntries: DirectoryEntry[] = [
        { name: 'new.ts', path: '/folder/new.ts', type: 'file', extension: '.ts', size: 50, modifiedAt: 2000 }
      ]
      mockApi.filesystem.readDirectory.mockResolvedValueOnce({ success: true, data: newEntries })

      useFileExplorerStore.setState({
        directoryContents: new Map([
          ['/folder', mockEntries]
        ])
      })

      await useFileExplorerStore.getState().refreshDirectory('/folder')

      expect(useFileExplorerStore.getState().directoryContents.get('/folder')).toEqual(newEntries)
    })

    it('should normalize path before refresh', async () => {
      await useFileExplorerStore.getState().refreshDirectory('C:\\Users\\folder')

      expect(mockApi.filesystem.readDirectory).toHaveBeenCalledWith('C:/Users/folder')
    })

    it('should not throw when refresh fails', async () => {
      mockApi.filesystem.readDirectory.mockRejectedValueOnce(new Error('fail'))

      await expect(
        useFileExplorerStore.getState().refreshDirectory('/folder')
      ).resolves.not.toThrow()
    })
  })

  describe('restoreExpandedDirs', () => {
    it('should restore only directories within root and skip missing paths', async () => {
      useFileExplorerStore.getState().setRootPath('/folder')

      mockApi.filesystem.readDirectory.mockImplementation(async (path: string) => {
        if (path === '/folder/src') {
          return { success: true, data: [] }
        }

        if (path === '/folder/missing') {
          throw new Error('missing')
        }

        return { success: true, data: mockEntries }
      })

      await useFileExplorerStore.getState().restoreExpandedDirs([
        '/folder',
        '/folder/src',
        '/folder/missing',
        '/other/src'
      ])

      const state = useFileExplorerStore.getState()
      expect(state.expandedDirs.has('/folder/src')).toBe(true)
      expect(state.expandedDirs.has('/other/src')).toBe(false)
      expect(mockApi.filesystem.readDirectory).toHaveBeenCalledWith('/folder/src')
      expect(mockApi.filesystem.readDirectory).toHaveBeenCalledWith('/folder/missing')
    })
  })

  describe('collapseAll', () => {
    it('should collapse everything except root', async () => {
      // Set up expanded tree
      useFileExplorerStore.setState({
        rootPath: '/folder',
        expandedDirs: new Set(['/folder', '/folder/src', '/folder/src/lib']),
        directoryContents: new Map([
          ['/folder', mockEntries],
          ['/folder/src', []],
          ['/folder/src/lib', []]
        ])
      })

      useFileExplorerStore.getState().collapseAll()

      const state = useFileExplorerStore.getState()
      expect(state.expandedDirs.size).toBe(1)
      expect(state.expandedDirs.has('/folder')).toBe(true)
      expect(state.directoryContents.size).toBe(1)
      expect(state.directoryContents.has('/folder')).toBe(true)
    })

    it('should unwatch non-root directories', () => {
      useFileExplorerStore.setState({
        rootPath: '/folder',
        expandedDirs: new Set(['/folder', '/folder/src'])
      })

      useFileExplorerStore.getState().collapseAll()

      expect(mockApi.filesystem.unwatchDirectory).toHaveBeenCalledWith('/folder/src')
      expect(mockApi.filesystem.unwatchDirectory).not.toHaveBeenCalledWith('/folder')
    })
  })

  describe('selectPath', () => {
    it('should set selected path', () => {
      useFileExplorerStore.getState().selectPath('/folder/file.ts')
      expect(useFileExplorerStore.getState().selectedPaths.has('/folder/file.ts')).toBe(true)
    })

    it('should clear selected path with null', () => {
      useFileExplorerStore.getState().selectPath('/folder/file.ts')
      useFileExplorerStore.getState().selectPath(null)
      expect(useFileExplorerStore.getState().selectedPaths.size).toBe(0)
    })
  })


  describe('setDirectoryContents / removeDirectoryContents', () => {
    it('should set and remove directory contents', () => {
      useFileExplorerStore.getState().setDirectoryContents('/dir', mockEntries)
      expect(useFileExplorerStore.getState().directoryContents.get('/dir')).toEqual(mockEntries)

      useFileExplorerStore.getState().removeDirectoryContents('/dir')
      expect(useFileExplorerStore.getState().directoryContents.has('/dir')).toBe(false)
    })
  })

  describe('visible-path selection', () => {
    function seedTree(): void {
      useFileExplorerStore.setState({
        rootPath: '/folder',
        expandedDirs: new Set(['/folder', '/folder/src']),
        directoryContents: new Map<string, DirectoryEntry[]>([
          [
            '/folder',
            [
              {
                name: 'src',
                path: '/folder/src',
                type: 'directory',
                extension: null,
                size: 0,
                modifiedAt: 0
              },
              {
                name: 'readme.md',
                path: '/folder/readme.md',
                type: 'file',
                extension: '.md',
                size: 0,
                modifiedAt: 0
              }
            ]
          ],
          [
            '/folder/src',
            [
              {
                name: 'lib',
                path: '/folder/src/lib',
                type: 'directory',
                extension: null,
                size: 0,
                modifiedAt: 0
              },
              {
                name: 'app.ts',
                path: '/folder/src/app.ts',
                type: 'file',
                extension: '.ts',
                size: 0,
                modifiedAt: 0
              }
            ]
          ],
          [
            '/folder/src/lib',
            [
              {
                name: 'deep.ts',
                path: '/folder/src/lib/deep.ts',
                type: 'file',
                extension: '.ts',
                size: 0,
                modifiedAt: 0
              }
            ]
          ]
        ])
      })
    }

    it('selects every visible path, skipping collapsed children', () => {
      seedTree()

      useFileExplorerStore.getState().selectAll()

      expect([...useFileExplorerStore.getState().selectedPaths]).toEqual([
        '/folder/src',
        '/folder/src/lib',
        '/folder/src/app.ts',
        '/folder/readme.md'
      ])
    })

    it('selects the visible range between two paths in display order', () => {
      seedTree()

      useFileExplorerStore.getState().selectPathRange('/folder/src/lib', '/folder/readme.md')

      expect([...useFileExplorerStore.getState().selectedPaths]).toEqual([
        '/folder/src/lib',
        '/folder/src/app.ts',
        '/folder/readme.md'
      ])
      expect(useFileExplorerStore.getState().lastClickedPath).toBe('/folder/readme.md')
    })

    it('selects the same range when the endpoints are given in reverse', () => {
      seedTree()

      useFileExplorerStore.getState().selectPathRange('/folder/readme.md', '/folder/src/lib')

      expect([...useFileExplorerStore.getState().selectedPaths]).toEqual([
        '/folder/src/lib',
        '/folder/src/app.ts',
        '/folder/readme.md'
      ])
    })

    it('leaves the selection alone when an endpoint is not visible', () => {
      seedTree()
      useFileExplorerStore.setState({ selectedPaths: new Set(['/folder/readme.md']) })

      useFileExplorerStore.getState().selectPathRange('/folder/src/lib/deep.ts', '/folder/readme.md')

      expect([...useFileExplorerStore.getState().selectedPaths]).toEqual(['/folder/readme.md'])
    })
  })
})
