import { create } from 'zustand'
import { useShallow } from 'zustand/shallow'
import type { Folder, FolderColor } from '@/types/folder'

export interface FolderState {
  // State
  folders: Folder[]
  activeFolderId: string
  isLoaded: boolean

  // Actions
  selectFolder: (id: string) => void
  addFolder: (name: string, color: FolderColor, path?: string, defaultShell?: string) => Folder
  updateFolder: (id: string, updates: Partial<Folder>) => void
  deleteFolder: (id: string) => void
  archiveFolder: (id: string) => void
  restoreFolder: (id: string) => void
  reorderFolders: (activeFolderIds: string[]) => void
  setFolders: (folders: Folder[], activeFolderId?: string) => void
}

export const useFolderStore = create<FolderState>((set, get) => ({
  folders: [],
  activeFolderId: '',
  isLoaded: false,

  selectFolder: (id: string): void => {
    set((state) => ({
      activeFolderId: id,
      folders: state.folders.map((p) => ({ ...p, isActive: p.id === id }))
    }))
  },

  addFolder: (name: string, color: FolderColor, path?: string, defaultShell?: string): Folder => {
    const newFolder: Folder = {
      id: Date.now().toString(),
      name,
      color,
      path,
      defaultShell,
      gitBranch: 'main'
    }
    set((state) => ({
      folders: [...state.folders, newFolder],
      activeFolderId: newFolder.id
    }))
    return newFolder
  },

  updateFolder: (id: string, updates: Partial<Folder>): void => {
    set((state) => ({
      folders: state.folders.map((p) => (p.id === id ? { ...p, ...updates } : p))
    }))
  },

  deleteFolder: (id: string): void => {
    const { folders, activeFolderId } = get()
    const remaining = folders.filter((p) => p.id !== id)
    set({
      folders: remaining,
      activeFolderId:
        activeFolderId === id && remaining.length > 0
          ? remaining[0].id
          : activeFolderId === id
            ? ''
            : activeFolderId
    })
  },

  archiveFolder: (id: string): void => {
    set((state) => ({
      folders: state.folders.map((p) => (p.id === id ? { ...p, isArchived: true } : p))
    }))
  },

  restoreFolder: (id: string): void => {
    set((state) => ({
      folders: state.folders.map((p) => (p.id === id ? { ...p, isArchived: false } : p))
    }))
  },

  reorderFolders: (activeFolderIds: string[]): void => {
    set((state) => {
      // Separate archived and active folders
      const archivedFolders = state.folders.filter((p) => p.isArchived)
      const activeFolders = state.folders.filter((p) => !p.isArchived)

      // Create a map for quick lookup
      const folderMap = new Map(activeFolders.map((p) => [p.id, p]))

      // Reorder active folders based on the new order
      const reorderedActive = activeFolderIds
        .map((id) => folderMap.get(id))
        .filter((p): p is Folder => p !== undefined)

      // Combine reordered active folders with archived folders
      return { folders: [...reorderedActive, ...archivedFolders] }
    })
  },

  setFolders: (folders: Folder[], activeFolderId?: string): void => {
    set({
      folders,
      activeFolderId: activeFolderId ?? (folders.length > 0 ? folders[0].id : ''),
      isLoaded: true
    })
  }
}))

// Selectors for performance (selective subscriptions)
export function useActiveFolder(): Folder | undefined {
  return useFolderStore(
    (state) => state.folders.find((p) => p.id === state.activeFolderId)
  )
}

export function useFolders(): Folder[] {
  return useFolderStore(useShallow((state) => state.folders))
}

export function useActiveFolderId(): string {
  return useFolderStore((state) => state.activeFolderId)
}

export function useFoldersLoaded(): boolean {
  return useFolderStore((state) => state.isLoaded)
}

export function useFolderActions(): Pick<
  FolderState,
  | 'selectFolder'
  | 'addFolder'
  | 'updateFolder'
  | 'deleteFolder'
  | 'archiveFolder'
  | 'restoreFolder'
  | 'reorderFolders'
> {
  return useFolderStore(
    useShallow((state) => ({
      selectFolder: state.selectFolder,
      addFolder: state.addFolder,
      updateFolder: state.updateFolder,
      deleteFolder: state.deleteFolder,
      archiveFolder: state.archiveFolder,
      restoreFolder: state.restoreFolder,
      reorderFolders: state.reorderFolders
    }))
  )
}
