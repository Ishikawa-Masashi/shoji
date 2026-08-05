import { useEffect, useRef } from 'react'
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

/** The one shape written to storage, built in one place rather than per caller. */
function toPersistedFolderData(
  folders: Folder[],
  activeFolderId: string
): PersistedFolderData {
  return {
    folders: folders.map(toPersistedFolder),
    activeFolderId,
    updatedAt: new Date().toISOString()
  }
}

/**
 * The folder a first run starts with.
 *
 * An empty app cannot do anything until a folder exists — every terminal,
 * editor and agent run is scoped to one — so the home directory stands in as a
 * workspace that is always there. Seeded only when nothing has ever been saved:
 * a user who deletes it has said they do not want it.
 *
 * Built through the store's `addFolder` so a seeded folder is the same kind of
 * thing as one the user adds, defaults and all.
 */
async function seedHomeFolder(): Promise<Folder | null> {
  const home = await systemApi.getHomeDirectory()
  if (!home.success || !home.data) return null

  return useFolderStore.getState().addFolder('Home', 'blue', home.data)
}

/** What was saved, under whichever name it was saved with. */
type SavedFolders = Pick<PersistedFolderData, 'folders' | 'activeFolderId'>

/**
 * Folders were called projects until the rename, so anything stored then lives
 * under the old key with the old field names. `migrated` says the caller should
 * write it back: leaving it would cost a failed read plus a legacy read on every
 * later start, for a user who never happens to change a folder.
 */
async function readSavedFolders(): Promise<{ saved: SavedFolders; migrated: boolean } | null> {
  const current = await persistenceApi.read<PersistedFolderData>(PersistenceKeys.folders)
  if (current.success && current.data) return { saved: current.data, migrated: false }

  const legacy = await persistenceApi.read<LegacyPersistedFolderData>(LEGACY_FOLDERS_KEY)
  if (!legacy.success || !legacy.data) return null

  return {
    saved: { folders: legacy.data.projects, activeFolderId: legacy.data.activeProjectId },
    migrated: true
  }
}

export function useFoldersLoader(): void {
  const setFolders = useFolderStore((state) => state.setFolders)

  useEffect(() => {
    async function load(): Promise<void> {
      const result = await readSavedFolders()
      if (result) {
        const folders = result.saved.folders.map(fromPersistedFolder)
        // Validate activeFolderId exists in folders
        const validActiveId = folders.some((p) => p.id === result.saved.activeFolderId)
          ? result.saved.activeFolderId
          : folders.length > 0
            ? folders[0].id
            : ''
        setFolders(folders, validActiveId)
        if (result.migrated) {
          await persistenceApi.write(
            PersistenceKeys.folders,
            toPersistedFolderData(folders, validActiveId)
          )
        }
        return
      }

      const seeded = await seedHomeFolder()
      // Same content either way; `setFolders` is also what marks the load done,
      // which `addFolder` alone does not.
      setFolders(seeded ? [seeded] : [], seeded?.id)
      if (!seeded) return

      // Written here rather than left to the auto-save, which ignores the first
      // change so that loading does not immediately write back. Without this the
      // folder would be re-seeded with a new id every launch, orphaning the
      // terminal layouts and snapshots stored under the old one.
      await persistenceApi.write(
        PersistenceKeys.folders,
        toPersistedFolderData([seeded], seeded.id)
      )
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

      // Use debounced write via API
      persistenceApi
        .writeDebounced(
          PersistenceKeys.folders,
          toPersistedFolderData(state.folders, state.activeFolderId)
        )
        .catch((err: unknown) => {
          console.error('Failed to auto-save folders:', err)
        })
    })

    return () => {
      unsubscribe()
    }
  }, [])
}
