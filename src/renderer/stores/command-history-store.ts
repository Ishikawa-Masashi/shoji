import { create } from 'zustand'

export interface CommandHistoryEntry {
  id: string
  command: string
  terminalName: string
  terminalId: string
  folderId: string
  timestamp: number
}

interface CommandHistoryState {
  entries: CommandHistoryEntry[]
  addCommand: (entry: Omit<CommandHistoryEntry, 'id'>) => void
  clearHistory: (folderId: string) => void
  setHistory: (entries: CommandHistoryEntry[]) => void
}

const MAX_HISTORY_ENTRIES = 500

export const useCommandHistoryStore = create<CommandHistoryState>((set) => ({
  entries: [],

  addCommand: (entry) =>
    set((state) => {
      const newEntry: CommandHistoryEntry = {
        ...entry,
        id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
      }
      // Add to front, limit total entries
      const filtered = state.entries.filter((e) => e.folderId === entry.folderId)
      const otherFolders = state.entries.filter((e) => e.folderId !== entry.folderId)
      const folderEntries = [newEntry, ...filtered].slice(0, MAX_HISTORY_ENTRIES)
      return {
        entries: [...folderEntries, ...otherFolders]
      }
    }),

  clearHistory: (folderId) =>
    set((state) => ({
      entries: state.entries.filter((e) => e.folderId !== folderId)
    })),

  setHistory: (entries) => set({ entries })
}))
