import { useEffect, useCallback } from 'react'
import { useCommandHistoryStore, CommandHistoryEntry } from '@/stores/command-history-store'
import { persistenceApi } from '@/lib/api'

export const COMMAND_HISTORY_KEY = (folderId: string) => `folders/${folderId}/command-history`

export function useCommandHistoryLoader(folderId: string | null): void {
  const setHistory = useCommandHistoryStore((state) => state.setHistory)
  const entries = useCommandHistoryStore((state) => state.entries)

  useEffect(() => {
    if (!folderId) return

    async function load(): Promise<void> {
      const result = await persistenceApi.read<CommandHistoryEntry[]>(
        COMMAND_HISTORY_KEY(folderId!) // folderId is guaranteed non-null here due to early return
      )
      if (result.success && result.data) {
        // Merge with existing entries from other folders
        const otherFolderEntries = entries.filter((e) => e.folderId !== folderId)
        setHistory([...result.data, ...otherFolderEntries])
      }
    }
    load()
    // Only run on folderId change, not on entries change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folderId, setHistory])
}

export function useSaveCommandHistory(folderId: string | null): () => Promise<void> {
  const entries = useCommandHistoryStore((state) => state.entries)

  return useCallback(async () => {
    if (!folderId) return
    const folderEntries = entries.filter((e) => e.folderId === folderId)
    await persistenceApi.write(COMMAND_HISTORY_KEY(folderId), folderEntries)
  }, [folderId, entries])
}

export function useAddCommand(): (
  command: string,
  terminalName: string,
  terminalId: string,
  folderId: string
) => Promise<void> {
  const addCommand = useCommandHistoryStore((state) => state.addCommand)

  return useCallback(
    async (command: string, terminalName: string, terminalId: string, folderId: string) => {
      // Don't store empty or whitespace-only commands
      const trimmed = command.trim()
      if (!trimmed) return

      addCommand({
        command: trimmed,
        terminalName,
        terminalId,
        folderId,
        timestamp: Date.now()
      })

      // Persist after adding
      const { entries } = useCommandHistoryStore.getState()
      const folderEntries = entries.filter((e) => e.folderId === folderId)
      await persistenceApi.write(COMMAND_HISTORY_KEY(folderId), folderEntries)
    },
    [addCommand]
  )
}

export function useCommandHistory(folderId: string | null): CommandHistoryEntry[] {
  const entries = useCommandHistoryStore((state) => state.entries)
  if (!folderId) return []
  return entries.filter((e) => e.folderId === folderId)
}

export function useAllCommandHistory(): CommandHistoryEntry[] {
  const entries = useCommandHistoryStore((state) => state.entries)
  // Return a sorted copy (newest-first) across all folders
  return [...entries].sort((a, b) => b.timestamp - a.timestamp)
}
