import { useCallback } from 'react'
import { dialogApi } from '@/lib/api'
import { basename } from '@/stores/filer-store'
import { useFolderStore } from '@/stores/folder-store'
import { useAppSettingsStore } from '@/stores/app-settings-store'
import type { FolderColor } from '@/types/folder'

/**
 * Add a folder by picking a directory.
 *
 * A folder *is* a directory here, so the picker is the whole question — name and
 * colour follow from it and from settings. Nothing else has to be asked before
 * the folder can be used.
 *
 * Stores are read when the picker returns rather than subscribed to: none of
 * this renders, and subscribing would re-render the caller on every unrelated
 * settings or folder change.
 */
export function useAddFolder(): () => Promise<void> {
  return useCallback(async () => {
    const result = await dialogApi.selectDirectory()
    // `null` is a cancelled dialog, which is not a failure to report.
    if (!result.success || !result.data) return

    const path = result.data
    const { folders, addFolder, selectFolder } = useFolderStore.getState()

    // Adding a directory that is already open means "take me to it" — a second
    // entry for one path would be two names for the same thing.
    const existing = folders.find((folder) => folder.path === path)
    if (existing) {
      selectFolder(existing.id)
      return
    }

    const color = useAppSettingsStore.getState().settings.defaultFolderColor
    addFolder(basename(path), (color as FolderColor) || 'blue', path)
  }, [])
}
