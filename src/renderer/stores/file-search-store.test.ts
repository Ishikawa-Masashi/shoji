import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    filesystem: {
      searchContentStreamStart: vi.fn(),
      searchContentStreamCancel: vi.fn(),
      searchFileNames: vi.fn(),
      onSearchContentBatch: vi.fn(),
      onSearchContentDone: vi.fn()
    }
  }
}))

vi.mock('@/lib/api', () => ({
  filesystemApi: mockApi.filesystem
}))

import { useFileSearchStore } from './file-search-store'

beforeEach(() => {
  mockApi.filesystem.searchContentStreamStart.mockReset().mockResolvedValue({ success: true })
  mockApi.filesystem.searchContentStreamCancel.mockReset().mockResolvedValue({ success: true })
  mockApi.filesystem.searchFileNames
    .mockReset()
    .mockResolvedValue({ success: true, data: { files: [] } })

  useFileSearchStore.setState({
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
    searchFolderPath: '',
    searchResultTab: 'content',
    searchUserSelectedTab: false,
    expandedSearchResultPaths: new Set<string>()
  })
})

describe('file-search-store', () => {
  it('starts a content stream for the folder it is given', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle')

    expect(mockApi.filesystem.searchContentStreamStart).toHaveBeenCalledWith(
      'search-1',
      '/folder',
      'needle'
    )
    expect(useFileSearchStore.getState().searchRequestId).toBe(1)
    expect(useFileSearchStore.getState().searchFolderPath).toBe('/folder')
  })

  it('does not search for a query shorter than two characters', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'a')

    expect(mockApi.filesystem.searchContentStreamStart).not.toHaveBeenCalled()
    expect(useFileSearchStore.getState().searchLoading).toBe(false)
    expect(useFileSearchStore.getState().searchResults).toEqual([])
  })

  it('cancels an in-flight stream when the query becomes too short', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle')

    await useFileSearchStore.getState().searchInRoot('/folder', 'a')

    expect(mockApi.filesystem.searchContentStreamCancel).toHaveBeenCalledWith('search-1')
  })

  it('reports a failed stream start as a search error', async () => {
    mockApi.filesystem.searchContentStreamStart.mockResolvedValue({
      success: false,
      error: 'ripgrep unavailable'
    })

    await useFileSearchStore.getState().searchInRoot('/folder', 'needle')

    expect(useFileSearchStore.getState().searchError).toBe('ripgrep unavailable')
    expect(useFileSearchStore.getState().searchLoading).toBe(false)
  })

  it('increases the request id monotonically across calls instead of restarting', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle')
    expect(useFileSearchStore.getState().searchRequestId).toBe(1)

    // Simulates the search view unmounting and remounting: nothing resets the store's
    // own counter, unlike the old component-owned ref that used to start over at 0.
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle again')
    expect(useFileSearchStore.getState().searchRequestId).toBe(2)
    expect(mockApi.filesystem.searchContentStreamStart).toHaveBeenLastCalledWith(
      'search-2',
      '/folder',
      'needle again'
    )
  })

  it('resets every field and cancels the active stream', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle')
    useFileSearchStore.setState({ searchResultTab: 'files', searchUserSelectedTab: true })

    useFileSearchStore.getState().resetSearch()

    expect(mockApi.filesystem.searchContentStreamCancel).toHaveBeenCalledWith('search-1')
    const state = useFileSearchStore.getState()
    expect(state.searchQuery).toBe('')
    expect(state.searchResults).toEqual([])
    expect(state.searchRequestId).toBe(0)
    expect(state.searchLastCompletedQuery).toBe('')
    expect(state.searchFolderPath).toBe('')
    expect(state.searchResultTab).toBe('content')
    expect(state.searchUserSelectedTab).toBe(false)
    expect(state.expandedSearchResultPaths.size).toBe(0)
  })

  it('toggles a file open and closed in the expanded set', () => {
    useFileSearchStore.getState().toggleExpandedSearchResult('/folder/a.ts')
    expect(useFileSearchStore.getState().expandedSearchResultPaths.has('/folder/a.ts')).toBe(true)

    useFileSearchStore.getState().toggleExpandedSearchResult('/folder/a.ts')
    expect(useFileSearchStore.getState().expandedSearchResultPaths.has('/folder/a.ts')).toBe(false)
  })

  it('clears the expanded set only when the trimmed query actually changes', () => {
    useFileSearchStore.getState().setSearchQuery('needle')
    useFileSearchStore.getState().toggleExpandedSearchResult('/folder/a.ts')

    // Trailing whitespace doesn't change the trimmed query, so the expanded set survives.
    useFileSearchStore.getState().setSearchQuery('needle ')
    expect(useFileSearchStore.getState().expandedSearchResultPaths.has('/folder/a.ts')).toBe(true)

    useFileSearchStore.getState().setSearchQuery('needle again')
    expect(useFileSearchStore.getState().expandedSearchResultPaths.has('/folder/a.ts')).toBe(false)
  })

  it('marks a tab as user-selected only through selectSearchResultTab', () => {
    useFileSearchStore.getState().setSearchResultTab('files')
    expect(useFileSearchStore.getState().searchUserSelectedTab).toBe(false)

    useFileSearchStore.getState().selectSearchResultTab('content')
    expect(useFileSearchStore.getState().searchResultTab).toBe('content')
    expect(useFileSearchStore.getState().searchUserSelectedTab).toBe(true)
  })

  it('drops stream events belonging to a superseded search', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle')

    // The subscription is registered on the first search and captured here so
    // the test can deliver an event the way the native side would.
    const [onBatch] = mockApi.filesystem.onSearchContentBatch.mock.calls[0] as [
      (event: {
        searchId: string
        results: Array<{ filePath: string; matches: Array<{ lineNumber: number; lineText: string }> }>
        truncated: boolean
      }) => void
    ]

    onBatch({
      searchId: 'search-0',
      results: [{ filePath: '/folder/stale.ts', matches: [{ lineNumber: 1, lineText: 'stale' }] }],
      truncated: false
    })

    expect(useFileSearchStore.getState().searchResults).toEqual([])

    onBatch({
      searchId: 'search-1',
      results: [{ filePath: '/folder/fresh.ts', matches: [{ lineNumber: 2, lineText: 'fresh' }] }],
      truncated: false
    })

    expect(useFileSearchStore.getState().searchResults).toHaveLength(1)
  })
})
