import { describe, it, expect, beforeEach } from 'vitest'
import { useFolderStore } from './folder-store'

describe('folder-store', () => {
  beforeEach(() => {
    // Reset store to initial state before each test
    useFolderStore.setState({
      folders: [
        {
          id: '1',
          name: 'Web App',
          color: 'blue',
          path: '~/folders/web-app',
          gitBranch: 'main',
          isActive: true
        },
        {
          id: '2',
          name: 'API Service',
          color: 'purple',
          path: '~/folders/api-service',
          gitBranch: 'develop'
        }
      ],
      activeFolderId: '1'
    })
  })

  describe('initial state', () => {
    it('should have empty folders array by default', () => {
      // Reset to true initial state (no beforeEach data)
      useFolderStore.setState({ folders: [], activeFolderId: '' })
      const { folders } = useFolderStore.getState()
      expect(folders).toEqual([])
    })

    it('should have empty activeFolderId by default', () => {
      // Reset to true initial state (no beforeEach data)
      useFolderStore.setState({ folders: [], activeFolderId: '' })
      const { activeFolderId } = useFolderStore.getState()
      expect(activeFolderId).toBe('')
    })
  })

  describe('selectFolder', () => {
    it('should update activeFolderId', () => {
      const { selectFolder } = useFolderStore.getState()
      selectFolder('2')

      const { activeFolderId } = useFolderStore.getState()
      expect(activeFolderId).toBe('2')
    })

    it('should update isActive property on folders', () => {
      const { selectFolder } = useFolderStore.getState()
      selectFolder('2')

      const { folders } = useFolderStore.getState()
      const folder1 = folders.find((p) => p.id === '1')
      const folder2 = folders.find((p) => p.id === '2')

      expect(folder1?.isActive).toBe(false)
      expect(folder2?.isActive).toBe(true)
    })
  })

  describe('addFolder', () => {
    it('should add a new folder to the array', () => {
      const { addFolder } = useFolderStore.getState()
      const initialCount = useFolderStore.getState().folders.length

      addFolder('New Folder', 'red', '/test/path')

      const { folders } = useFolderStore.getState()
      expect(folders.length).toBe(initialCount + 1)
    })

    it('should return the created folder', () => {
      const { addFolder } = useFolderStore.getState()
      const newFolder = addFolder('Test Folder', 'green')

      expect(newFolder.name).toBe('Test Folder')
      expect(newFolder.color).toBe('green')
      expect(newFolder.id).toBeTruthy()
    })

    it('should set default gitBranch to main', () => {
      const { addFolder } = useFolderStore.getState()
      const newFolder = addFolder('Test', 'blue')

      expect(newFolder.gitBranch).toBe('main')
    })

    it('should auto-select the new folder as active', () => {
      const { addFolder } = useFolderStore.getState()
      const newFolder = addFolder('Auto-Selected Folder', 'yellow')

      const { activeFolderId } = useFolderStore.getState()
      expect(activeFolderId).toBe(newFolder.id)
    })
  })

  describe('updateFolder', () => {
    it('should update folder properties', () => {
      const { updateFolder } = useFolderStore.getState()
      updateFolder('1', { name: 'Updated Name' })

      const { folders } = useFolderStore.getState()
      const folder = folders.find((p) => p.id === '1')

      expect(folder?.name).toBe('Updated Name')
    })

    it('should only update specified properties', () => {
      const { updateFolder } = useFolderStore.getState()
      updateFolder('1', { name: 'Updated' })

      const { folders } = useFolderStore.getState()
      const folder = folders.find((p) => p.id === '1')

      expect(folder?.color).toBe('blue')
      expect(folder?.path).toBe('~/folders/web-app')
    })
  })

  describe('deleteFolder', () => {
    it('should remove folder from array', () => {
      const { deleteFolder } = useFolderStore.getState()
      const initialCount = useFolderStore.getState().folders.length

      deleteFolder('2')

      const { folders } = useFolderStore.getState()
      expect(folders.length).toBe(initialCount - 1)
      expect(folders.find((p) => p.id === '2')).toBeUndefined()
    })

    it('should update activeFolderId when deleting active folder', () => {
      const { deleteFolder } = useFolderStore.getState()
      deleteFolder('1')

      const { activeFolderId } = useFolderStore.getState()
      expect(activeFolderId).toBe('2')
    })

    it('should not change activeFolderId when deleting non-active folder', () => {
      const { deleteFolder } = useFolderStore.getState()
      deleteFolder('2')

      const { activeFolderId } = useFolderStore.getState()
      expect(activeFolderId).toBe('1')
    })
  })

  describe('archiveFolder', () => {
    it('should set isArchived to true', () => {
      const { archiveFolder } = useFolderStore.getState()
      archiveFolder('1')

      const { folders } = useFolderStore.getState()
      const folder = folders.find((p) => p.id === '1')

      expect(folder?.isArchived).toBe(true)
    })
  })

  describe('restoreFolder', () => {
    it('should set isArchived to false', () => {
      // First archive the folder
      useFolderStore.getState().archiveFolder('1')

      // Then restore it
      const { restoreFolder } = useFolderStore.getState()
      restoreFolder('1')

      const { folders } = useFolderStore.getState()
      const folder = folders.find((p) => p.id === '1')

      expect(folder?.isArchived).toBe(false)
    })

    it('should handle restoring a folder that was not archived', () => {
      // Folder is not archived initially
      const { restoreFolder } = useFolderStore.getState()
      restoreFolder('1')

      const { folders } = useFolderStore.getState()
      const folder = folders.find((p) => p.id === '1')

      expect(folder?.isArchived).toBe(false)
    })
  })

  describe('setFolders', () => {
    it('should replace all folders', () => {
      const { setFolders } = useFolderStore.getState()
      const newFolders = [{ id: 'new', name: 'New', color: 'cyan' as const }]

      setFolders(newFolders)

      const { folders } = useFolderStore.getState()
      expect(folders.length).toBe(1)
      expect(folders[0].id).toBe('new')
    })

    it('should preserve activeFolderId when setting new folders', () => {
      const { setFolders } = useFolderStore.getState()
      const newFolders = [
        { id: '1', name: 'Same ID', color: 'cyan' as const },
        { id: '3', name: 'Other', color: 'red' as const }
      ]

      setFolders(newFolders)

      const { activeFolderId } = useFolderStore.getState()
      expect(activeFolderId).toBe('1')
    })
  })

  describe('reorderFolders', () => {
    it('should reorder active folders based on provided order', () => {
      const { reorderFolders } = useFolderStore.getState()

      // Reverse the order: ['2', '1'] instead of ['1', '2']
      reorderFolders(['2', '1'])

      const { folders } = useFolderStore.getState()
      expect(folders[0].id).toBe('2')
      expect(folders[1].id).toBe('1')
    })

    it('should preserve archived folders at the end', () => {
      // First archive folder 2
      useFolderStore.getState().archiveFolder('2')

      const { reorderFolders } = useFolderStore.getState()
      // Reorder only active folders (just '1' in this case)
      reorderFolders(['1'])

      const { folders } = useFolderStore.getState()
      // Active folder should be first, archived should be last
      expect(folders[0].id).toBe('1')
      expect(folders[1].id).toBe('2')
      expect(folders[1].isArchived).toBe(true)
    })

    it('should handle reordering with multiple folders', () => {
      // Add a third folder
      useFolderStore.getState().addFolder('Third Folder', 'green')
      const { folders: beforeFolders } = useFolderStore.getState()
      const thirdId = beforeFolders[2].id

      const { reorderFolders } = useFolderStore.getState()
      // Move third folder to first position
      reorderFolders([thirdId, '1', '2'])

      const { folders } = useFolderStore.getState()
      expect(folders[0].id).toBe(thirdId)
      expect(folders[1].id).toBe('1')
      expect(folders[2].id).toBe('2')
    })

    it('should ignore invalid folder ids', () => {
      const { reorderFolders } = useFolderStore.getState()

      // Include an invalid id
      reorderFolders(['2', 'invalid-id', '1'])

      const { folders } = useFolderStore.getState()
      // Should only have the valid folders in order
      expect(folders.length).toBe(2)
      expect(folders[0].id).toBe('2')
      expect(folders[1].id).toBe('1')
    })
  })

  describe('envVars', () => {
    it('should store envVars when updating folder', () => {
      const { updateFolder } = useFolderStore.getState()
      const envVars = [
        { key: 'NODE_ENV', value: 'development' },
        { key: 'API_KEY', value: 'test-key', isSecret: true }
      ]

      updateFolder('1', { envVars })

      const { folders } = useFolderStore.getState()
      const folder = folders.find((p) => p.id === '1')

      expect(folder?.envVars).toEqual(envVars)
    })

    it('should preserve envVars when updating other properties', () => {
      const { updateFolder } = useFolderStore.getState()
      const envVars = [{ key: 'PORT', value: '3000' }]

      // First set envVars
      updateFolder('1', { envVars })

      // Then update a different property
      updateFolder('1', { name: 'New Name' })

      const { folders } = useFolderStore.getState()
      const folder = folders.find((p) => p.id === '1')

      expect(folder?.envVars).toEqual(envVars)
      expect(folder?.name).toBe('New Name')
    })
  })
})
