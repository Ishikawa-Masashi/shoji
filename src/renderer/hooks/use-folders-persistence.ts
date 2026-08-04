import { useEffect, useCallback, useRef } from 'react'
import { useFolderStore } from '@/stores/folder-store'
import { persistenceApi, systemApi } from '@/lib/api'
import { LEGACY_FOLDERS_KEY, PersistenceKeys } from '../../shared/types/persistence.types'
import type {
  LegacyPersistedFolderData,
  PersistedFolderData,
  PersistedFolder
} from '../../shared/types/persistence.types'
import type { Folder, FolderColor } from '@/types/folder'

function toPersistedFolder(folder: Folder): PersistedFolder {
  return {
    id: folder.id,
    name: folder.name,
    color: folder.color,
    path: folder.path,
    isArchived: folder.isArchived,
    gitBranch: folder.gitBranch,
    defaultShell: folder.defaultShell,
    // TODO: Secret values (isSecret===true) should be stored in secure OS storage (keyring/secureStore)
    // instead of plaintext. For now, we persist all values but this is a security concern.
    // A future PR should implement secure storage for secrets.
    envVars: folder.envVars?.map((envVar) => ({
      key: envVar.key,
      value: envVar.value,
      isSecret: envVar.isSecret
    }))
  }
}

function fromPersistedFolder(persisted: PersistedFolder): Folder {
  return {
    id: persisted.id,
    name: persisted.name,
    color: persisted.color as FolderColor,
    path: persisted.path,
    isArchived: persisted.isArchived,
    gitBranch: persisted.gitBranch,
    defaultShell: persisted.defaultShell,
    envVars: persisted.envVars?.map((envVar) => ({
      key: envVar.key,
      value: envVar.value,
      isSecret: envVar.isSecret
    }))
  }
}

/**
 * The folder a first run starts with.
 *
 * An empty app cannot do anything until a folder exists — every terminal,
 * editor and agent run is scoped to one — so the home directory stands in as a
 * workspace that is always there. Seeded only when nothing has ever been saved:
 * a user who deletes it has said they do not want it.
 */
async function createHomeFolder(): Promise<Folder[]> {
  const home = await systemApi.getHomeDirectory()
  if (!home.success || !home.data) return []

  return [
    {
      id: Date.now().toString(),
      name: 'Home',
      color: 'blue',
      path: home.data
    }
  ]
}

/**
 * What was saved, under whichever name it was saved with.
 *
 * Folders were called projects until the rename, so anything stored then lives
 * under the old key with the old field names. Read here rather than migrated in
 * place: the next write lands on the new key, and the old one is simply left.
 */
async function readSavedFolders(): Promise<PersistedFolderData | null> {
  const current = await persistenceApi.read<PersistedFolderData>(PersistenceKeys.folders)
  if (current.success && current.data) return current.data

  const legacy = await persistenceApi.read<LegacyPersistedFolderData>(LEGACY_FOLDERS_KEY)
  if (!legacy.success || !legacy.data) return null

  return {
    folders: legacy.data.projects,
    activeFolderId: legacy.data.activeProjectId,
    updatedAt: new Date().toISOString()
  }
}

export function useFoldersLoader(): void {
  const setFolders = useFolderStore((state) => state.setFolders)

  useEffect(() => {
    async function load(): Promise<void> {
      const saved = await readSavedFolders()
      if (saved) {
        const folders = saved.folders.map(fromPersistedFolder)
        // Validate activeFolderId exists in folders
        const validActiveId = folders.some((p) => p.id === saved.activeFolderId)
          ? saved.activeFolderId
          : folders.length > 0
            ? folders[0].id
            : ''
        setFolders(folders, validActiveId)
        return
      }

      const seeded = await createHomeFolder()
      setFolders(seeded)
      if (seeded.length === 0) return

      // Written here rather than left to the auto-save, which ignores the first
      // change so that loading does not immediately write back. Without this the
      // folder would be re-seeded with a new id every launch, orphaning the
      // terminal layouts and snapshots stored under the old one.
      await persistenceApi.write(PersistenceKeys.folders, {
        folders: seeded.map(toPersistedFolder),
        activeFolderId: seeded[0].id,
        updatedAt: new Date().toISOString()
      })
    }
    load()
  }, [setFolders])
}

/**
 * Hook to auto-save folders when the store changes
 * Subscribes to folder store changes and triggers debounced writes
 */
export function useFoldersAutoSave(): void {
  const hasInitialized = useRef(false)

  useEffect(() => {
    // Subscribe to folder store changes
    const unsubscribe = useFolderStore.subscribe((state, prevState) => {
      // Skip the first state change (from loading)
      if (!hasInitialized.current) {
        hasInitialized.current = true
        return
      }

      // Only save if folders or activeFolderId changed
      if (
        state.folders === prevState.folders &&
        state.activeFolderId === prevState.activeFolderId
      ) {
        return
      }

      const data: PersistedFolderData = {
        folders: state.folders.map(toPersistedFolder),
        activeFolderId: state.activeFolderId,
        updatedAt: new Date().toISOString()
      }

      // Use debounced write via API
      persistenceApi
        .writeDebounced(PersistenceKeys.folders, data)
        .catch((err: unknown) => {
          console.error('Failed to auto-save folders:', err)
        })
    })

    return () => {
      unsubscribe()
    }
  }, [])
}

export function usePersistFolders(): () => Promise<void> {
  return useCallback(async () => {
    const { folders, activeFolderId } = useFolderStore.getState()
    const data: PersistedFolderData = {
      folders: folders.map(toPersistedFolder),
      activeFolderId,
      updatedAt: new Date().toISOString()
    }
    await persistenceApi.writeDebounced(PersistenceKeys.folders, data)
  }, [])
}

export function usePersistFoldersImmediate(): () => Promise<void> {
  return useCallback(async () => {
    const { folders, activeFolderId } = useFolderStore.getState()
    const data: PersistedFolderData = {
      folders: folders.map(toPersistedFolder),
      activeFolderId,
      updatedAt: new Date().toISOString()
    }
    await persistenceApi.write(PersistenceKeys.folders, data)
  }, [])
}

export function useDeleteFolderWithCascade(): (id: string) => Promise<void> {
  return useCallback(async (id: string) => {
    // First delete the folder from the store
    useFolderStore.getState().deleteFolder(id)

    // Cascade delete: remove terminal layout and snapshots for this folder
    await Promise.all([
      persistenceApi.delete(PersistenceKeys.terminals(id)),
      persistenceApi.delete(PersistenceKeys.snapshots(id))
    ])

    // Persist the updated folders list
    const { folders, activeFolderId } = useFolderStore.getState()
    const data: PersistedFolderData = {
      folders: folders.map(toPersistedFolder),
      activeFolderId,
      updatedAt: new Date().toISOString()
    }
    await persistenceApi.write(PersistenceKeys.folders, data)
  }, [])
}
