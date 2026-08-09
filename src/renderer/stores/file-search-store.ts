import { create } from 'zustand'
import { useShallow } from 'zustand/shallow'
import type { FileSearchResult } from '@shared/types/filesystem.types'
import { filesystemApi } from '@/lib/api'

export type SearchResultTab = 'content' | 'files'

export interface FileSearchState {
  searchQuery: string
  searchResults: FileSearchResult[]
  searchFileNameMatches: string[]
  searchLoading: boolean
  searchError: string | null
  searchTruncated: boolean
  searchScannedFiles: number
  searchFailedFiles: number
  searchRequestId: number
  searchLastCompletedQuery: string
  /**
   * Which result list is showing, and which files have their matches expanded.
   *
   * These live in the store rather than in the view because the sidebar mounts
   * one view at a time: leaving the search view unmounts it, and component
   * state would drop the user's place every time they went to look at the tree.
   */
  searchResultTab: SearchResultTab
  expandedSearchResultPaths: Set<string>

  setSearchQuery: (query: string) => void
  searchInRoot: (rootPath: string, query: string, requestId: number) => Promise<void>
  resetSearch: () => void
  setSearchResultTab: (tab: SearchResultTab) => void
  toggleExpandedSearchResult: (filePath: string) => void
  clearExpandedSearchResults: () => void
}

let streamSubscribed = false

function ensureSearchStreamSubscription(
  set: (partial: Partial<FileSearchState>) => void,
  get: () => FileSearchState
): void {
  if (streamSubscribed) return
  streamSubscribed = true

  filesystemApi.onSearchContentBatch((event) => {
    const state = get()
    const activeId = `search-${state.searchRequestId}`
    if (event.searchId !== activeId) return

    const merged = new Map(state.searchResults.map((file) => [file.filePath, file]))
    for (const file of event.results) merged.set(file.filePath, file)

    set({
      searchResults: Array.from(merged.values()),
      searchTruncated: event.truncated || state.searchTruncated
    })
  })

  filesystemApi.onSearchContentDone((event) => {
    const state = get()
    const activeId = `search-${state.searchRequestId}`
    if (event.searchId !== activeId) return

    set({
      searchLoading: false,
      searchError: event.error ?? null,
      searchTruncated: event.truncated,
      searchScannedFiles: event.scannedFiles,
      searchFailedFiles: event.failedFiles,
      searchLastCompletedQuery: state.searchQuery.trim()
    })
  })
}

export const useFileSearchStore = create<FileSearchState>((set, get) => ({
  searchQuery: '',
  searchResults: [],
  searchFileNameMatches: [],
  searchLoading: false,
  searchError: null,
  searchTruncated: false,
  searchScannedFiles: 0,
  searchFailedFiles: 0,
  searchRequestId: 0,
  searchLastCompletedQuery: '',
  searchResultTab: 'content',
  expandedSearchResultPaths: new Set<string>(),

  setSearchQuery: (query: string): void => {
    set({ searchQuery: query })
  },

  searchInRoot: async (rootPath: string, query: string, requestId: number): Promise<void> => {
    const trimmed = query.trim()
    if (!trimmed || trimmed.length < 2) {
      const activeRequestId = get().searchRequestId
      if (activeRequestId > 0) {
        void filesystemApi.searchContentStreamCancel(`search-${activeRequestId}`)
      }
      set({
        searchLoading: false,
        searchError: null,
        searchResults: [],
        searchFileNameMatches: [],
        searchTruncated: false,
        searchScannedFiles: 0,
        searchFailedFiles: 0,
        searchRequestId: requestId
      })
      return
    }

    ensureSearchStreamSubscription(set, get)

    const activeRequestId = get().searchRequestId
    if (activeRequestId > 0) {
      void filesystemApi.searchContentStreamCancel(`search-${activeRequestId}`)
    }

    const { searchLastCompletedQuery, searchResults } = get()
    if (
      searchLastCompletedQuery &&
      trimmed.toLowerCase().startsWith(searchLastCompletedQuery.toLowerCase()) &&
      searchResults.length > 0
    ) {
      const filtered = searchResults
        .map((file) => ({
          ...file,
          matches: file.matches.filter((match) =>
            match.lineText.toLowerCase().includes(trimmed.toLowerCase())
          )
        }))
        .filter((file) => file.matches.length > 0)
      set({
        searchResults: filtered,
        searchFileNameMatches: [],
        searchLoading: true,
        searchError: null,
        searchRequestId: requestId,
        searchTruncated: false,
        searchScannedFiles: 0,
        searchFailedFiles: 0
      })
    } else {
      set({
        searchLoading: true,
        searchError: null,
        searchRequestId: requestId,
        searchResults: [],
        searchFileNameMatches: [],
        searchTruncated: false,
        searchScannedFiles: 0,
        searchFailedFiles: 0
      })
    }

    const streamStart = await filesystemApi.searchContentStreamStart(
      `search-${requestId}`,
      rootPath,
      trimmed
    )

    if (get().searchRequestId !== requestId) {
      void filesystemApi.searchContentStreamCancel(`search-${requestId}`)
      return
    }

    const fileNameResult = await filesystemApi.searchFileNames(rootPath, trimmed)
    if (get().searchRequestId === requestId && fileNameResult.success) {
      set({ searchFileNameMatches: fileNameResult.data.files })
    }

    if (!streamStart.success) {
      set({
        searchLoading: false,
        searchError: streamStart.error,
        searchResults: [],
        searchFileNameMatches: [],
        searchTruncated: false,
        searchScannedFiles: 0,
        searchFailedFiles: 0
      })
    }
  },

  resetSearch: (): void => {
    const activeRequestId = get().searchRequestId
    if (activeRequestId > 0) {
      void filesystemApi.searchContentStreamCancel(`search-${activeRequestId}`)
    }
    set({
      searchQuery: '',
      searchResults: [],
      searchFileNameMatches: [],
      searchLoading: false,
      searchError: null,
      searchTruncated: false,
      searchScannedFiles: 0,
      searchFailedFiles: 0,
      searchRequestId: 0,
      searchLastCompletedQuery: '',
      searchResultTab: 'content',
      expandedSearchResultPaths: new Set<string>()
    })
  },

  setSearchResultTab: (tab: SearchResultTab): void => {
    set({ searchResultTab: tab })
  },

  toggleExpandedSearchResult: (filePath: string): void => {
    const next = new Set(get().expandedSearchResultPaths)
    if (next.has(filePath)) {
      next.delete(filePath)
    } else {
      next.add(filePath)
    }
    set({ expandedSearchResultPaths: next })
  },

  clearExpandedSearchResults: (): void => {
    set({ expandedSearchResultPaths: new Set<string>() })
  }
}))

export function useFileSearch(): Pick<
  FileSearchState,
  | 'searchQuery'
  | 'searchResults'
  | 'searchFileNameMatches'
  | 'searchLoading'
  | 'searchError'
  | 'searchTruncated'
  | 'searchScannedFiles'
  | 'searchFailedFiles'
  | 'searchLastCompletedQuery'
  | 'searchResultTab'
  | 'expandedSearchResultPaths'
> {
  return useFileSearchStore(
    useShallow((state) => ({
      searchQuery: state.searchQuery,
      searchResults: state.searchResults,
      searchFileNameMatches: state.searchFileNameMatches,
      searchLoading: state.searchLoading,
      searchError: state.searchError,
      searchTruncated: state.searchTruncated,
      searchScannedFiles: state.searchScannedFiles,
      searchFailedFiles: state.searchFailedFiles,
      searchLastCompletedQuery: state.searchLastCompletedQuery,
      searchResultTab: state.searchResultTab,
      expandedSearchResultPaths: state.expandedSearchResultPaths
    }))
  )
}

export function useFileSearchActions(): Pick<
  FileSearchState,
  | 'setSearchQuery'
  | 'searchInRoot'
  | 'resetSearch'
  | 'setSearchResultTab'
  | 'toggleExpandedSearchResult'
  | 'clearExpandedSearchResults'
> {
  return useFileSearchStore(
    useShallow((state) => ({
      setSearchQuery: state.setSearchQuery,
      searchInRoot: state.searchInRoot,
      resetSearch: state.resetSearch,
      setSearchResultTab: state.setSearchResultTab,
      toggleExpandedSearchResult: state.toggleExpandedSearchResult,
      clearExpandedSearchResults: state.clearExpandedSearchResults
    }))
  )
}
