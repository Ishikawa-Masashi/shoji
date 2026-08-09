import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { FileSearch } from './FileSearch'

const mockSetSearchQuery = vi.fn()
const mockSearchInRoot = vi.fn()
const mockResetSearch = vi.fn()
const mockSetSearchResultTab = vi.fn()
const mockSelectSearchResultTab = vi.fn()
const mockToggleExpandedSearchResult = vi.fn()
const mockClearExpandedSearchResults = vi.fn()

const mockOpenFile = vi.fn()
const mockSetViewMode = vi.fn()
const mockUpdateCursorPosition = vi.fn()
const mockAddEditorTab = vi.fn()

const mockSearchState = {
  searchQuery: '',
  searchResults: [] as Array<{
    filePath: string
    matches: Array<{ lineNumber: number; lineText: string }>
  }>,
  searchFileNameMatches: [] as string[],
  searchLoading: false,
  searchError: null as string | null,
  searchTruncated: false,
  searchScannedFiles: 0,
  searchFailedFiles: 0,
  searchLastCompletedQuery: '',
  searchFolderPath: '',
  searchResultTab: 'content' as 'content' | 'files',
  searchUserSelectedTab: false,
  expandedSearchResultPaths: new Set<string>()
}

vi.mock('@/stores/file-search-store', () => ({
  useFileSearch: () => mockSearchState,
  useFileSearchActions: () => ({
    setSearchQuery: mockSetSearchQuery,
    searchInRoot: mockSearchInRoot,
    resetSearch: mockResetSearch,
    setSearchResultTab: mockSetSearchResultTab,
    selectSearchResultTab: mockSelectSearchResultTab,
    toggleExpandedSearchResult: mockToggleExpandedSearchResult,
    clearExpandedSearchResults: mockClearExpandedSearchResults
  }),
  // The folder-mismatch reset effect reads this directly instead of subscribing to it,
  // so the mock needs to expose the same getState() shape as the real store.
  useFileSearchStore: {
    getState: () => mockSearchState
  }
}))

vi.mock('@/stores/editor-store', () => ({
  useEditorStore: {
    getState: vi.fn(() => ({
      openFile: mockOpenFile,
      setViewMode: mockSetViewMode,
      updateCursorPosition: mockUpdateCursorPosition
    }))
  }
}))

vi.mock('@/stores/workspace-store', () => ({
  useWorkspaceStore: {
    getState: vi.fn(() => ({
      addEditorTab: mockAddEditorTab
    }))
  }
}))

beforeEach(() => {
  vi.clearAllMocks()
  mockOpenFile.mockResolvedValue(undefined)
  mockSearchState.searchQuery = ''
  mockSearchState.searchResults = []
  mockSearchState.searchFileNameMatches = []
  mockSearchState.searchLoading = false
  mockSearchState.searchError = null
  mockSearchState.searchTruncated = false
  mockSearchState.searchScannedFiles = 0
  mockSearchState.searchFailedFiles = 0
  mockSearchState.searchLastCompletedQuery = ''
  mockSearchState.searchFolderPath = ''
  mockSearchState.searchResultTab = 'content'
  mockSearchState.searchUserSelectedTab = false
  mockSearchState.expandedSearchResultPaths = new Set<string>()
  delete (window as unknown as { __shojiPendingRevealLine?: unknown }).__shojiPendingRevealLine
})

describe('FileSearch', () => {
  it('renders the helper state for queries that are too short', () => {
    mockSearchState.searchQuery = 'a'

    render(<FileSearch folderPath="/folder" />)

    expect(screen.getByLabelText('Search files and content')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search files and content…')).toBeInTheDocument()
    expect(screen.getByText('Keep typing to start searching')).toBeInTheDocument()
    expect(screen.getByText('Type at least 2 characters to search file names and content.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument()
  })

  it('renders search tabs and grouped content results with compact hierarchy', () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchResults = [{
      filePath: '/folder/src/FileExplorer.tsx',
      matches: [{ lineNumber: 12, lineText: 'const term = createExplorerSearch();' }]
    }]
    mockSearchState.searchFileNameMatches = ['/folder/src/term-search.ts']

    const { rerender } = render(<FileSearch folderPath="/folder" />)

    expect(screen.getByRole('tab', { name: /Content 1/i })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: /Files 1/i })).toBeInTheDocument()
    expect(screen.getByText('FileExplorer.tsx')).toBeInTheDocument()
    expect(screen.getByText('src/FileExplorer.tsx')).toBeInTheDocument()
    expect(screen.getByText(/createExplorerSearch\(\)/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: /Files 1/i }))

    expect(mockSelectSearchResultTab).toHaveBeenCalledWith('files')

    mockSearchState.searchResultTab = 'files'
    rerender(<FileSearch folderPath="/folder" />)

    expect(screen.getByRole('tab', { name: /Files 1/i })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('term-search.ts')).toBeInTheDocument()
  })

  it('auto-selects the Files tab once content results are empty but file-name matches exist', () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchFileNameMatches = ['/folder/src/term-search.ts']

    render(<FileSearch folderPath="/folder" />)

    expect(mockSetSearchResultTab).toHaveBeenCalledWith('files')
  })

  it('auto-selects the Content tab once file-name matches are empty but content results exist', () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchResultTab = 'files'
    mockSearchState.searchResults = [{
      filePath: '/folder/src/FileExplorer.tsx',
      matches: [{ lineNumber: 12, lineText: 'const term = createExplorerSearch();' }]
    }]
    mockSearchState.searchFileNameMatches = []

    render(<FileSearch folderPath="/folder" />)

    expect(mockSetSearchResultTab).toHaveBeenCalledWith('content')
  })

  it('opens file-name search results with existing editor behavior', async () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchFileNameMatches = ['/folder/src/term-search.ts']
    // The real store auto-selects the Files tab once content comes back empty (proven by the
    // preceding test); the mock here is a static value, not reactive, so this test sets what
    // that effect would have produced in order to exercise the click handler.
    mockSearchState.searchResultTab = 'files'

    render(<FileSearch folderPath="/folder" />)

    fireEvent.click(screen.getByText('term-search.ts').closest('button')!)

    await waitFor(() => {
      expect(mockOpenFile).toHaveBeenCalledWith('/folder/src/term-search.ts')
      expect(mockAddEditorTab).toHaveBeenCalledWith('/folder/src/term-search.ts')
      expect(mockUpdateCursorPosition).toHaveBeenCalledWith('/folder/src/term-search.ts', 1, 1)
    })
  })

  it('opens content search matches at the matched line', async () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchResults = [{
      filePath: '/folder/src/FileExplorer.tsx',
      matches: [{ lineNumber: 27, lineText: 'const term = createExplorerSearch();' }]
    }]

    render(<FileSearch folderPath="/folder" />)

    await act(async () => {
      fireEvent.click(screen.getByText(/createExplorerSearch\(\)/))
      await Promise.resolve()
    })

    await waitFor(() => {
      expect(mockOpenFile).toHaveBeenCalledWith('/folder/src/FileExplorer.tsx')
      expect(mockAddEditorTab).toHaveBeenCalledWith('/folder/src/FileExplorer.tsx')
      expect(mockUpdateCursorPosition).toHaveBeenCalledWith('/folder/src/FileExplorer.tsx', 27, 1)
      expect((window as unknown as { __shojiPendingRevealLine?: { filePath: string; lineNumber: number; searchTerm?: string } }).__shojiPendingRevealLine).toEqual({
        filePath: '/folder/src/FileExplorer.tsx',
        lineNumber: 27,
        searchTerm: 'term'
      })
    })
  })

  it('renders empty and degraded search states clearly', () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchTruncated = true
    mockSearchState.searchScannedFiles = 42
    mockSearchState.searchFailedFiles = 3

    render(<FileSearch folderPath="/folder" />)

    expect(screen.getByText('No matches for “term”')).toBeInTheDocument()
    expect(screen.getByText('Try a different term or a shorter phrase to broaden the search.')).toBeInTheDocument()
    expect(screen.getByText('Results were truncated for performance. 3 files were skipped. Scanned 42 files.')).toBeInTheDocument()
  })

  it('renders loading and error search states', () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLoading = true

    const { rerender } = render(<FileSearch folderPath="/folder" />)

    expect(screen.getByText('Searching for “term”…')).toBeInTheDocument()

    mockSearchState.searchLoading = false
    mockSearchState.searchError = 'ripgrep unavailable'
    rerender(<FileSearch folderPath="/folder" />)

    expect(screen.getByText('Search unavailable')).toBeInTheDocument()
    expect(screen.getByText('ripgrep unavailable')).toBeInTheDocument()
  })

  it('keeps tabs visible and selectable while loading continues', () => {
    mockSearchState.searchQuery = 'terminal'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchResults = [{
      filePath: '/folder/src/FileExplorer.tsx',
      matches: [{ lineNumber: 12, lineText: 'const term = createExplorerSearch();' }]
    }]
    mockSearchState.searchFileNameMatches = ['/folder/src/term-search.ts']
    mockSearchState.searchLoading = true

    const { rerender } = render(<FileSearch folderPath="/folder" />)

    expect(screen.getByText('Searching for “terminal”…')).toBeInTheDocument()
    expect(screen.getByText('Finishing the latest search before showing refreshed matches.')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Content 1/i })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: /Files 1/i }))

    expect(mockSelectSearchResultTab).toHaveBeenCalledWith('files')

    mockSearchState.searchResultTab = 'files'
    rerender(<FileSearch folderPath="/folder" />)

    expect(screen.getByRole('tab', { name: /Files 1/i })).toHaveAttribute('aria-selected', 'true')
  })

  it('surfaces partial-error messaging alongside current results', () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchError = 'Some files timed out'
    mockSearchState.searchResults = [{
      filePath: '/folder/src/FileExplorer.tsx',
      matches: [{ lineNumber: 12, lineText: 'const term = createExplorerSearch();' }]
    }]

    render(<FileSearch folderPath="/folder" />)

    expect(screen.getByText('Partial results for “term”')).toBeInTheDocument()
    expect(screen.getByText('Some files timed out Showing the matches that were found before the search stopped.')).toBeInTheDocument()
    expect(screen.getByText('FileExplorer.tsx')).toBeInTheDocument()
  })

  it('does not show expand/collapse controls when a file has exactly three matches', () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchResults = [{
      filePath: '/folder/src/ThreeMatches.tsx',
      matches: [
        { lineNumber: 10, lineText: 'term first' },
        { lineNumber: 11, lineText: 'term second' },
        { lineNumber: 12, lineText: 'term third' }
      ]
    }]

    render(<FileSearch folderPath="/folder" />)

    expect(screen.queryByRole('button', { name: /Show \d+ more/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show less' })).not.toBeInTheDocument()
  })

  it('shows only the first three content hits until expanded', () => {
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchResults = [{
      filePath: '/folder/src/FileExplorer.tsx',
      matches: [
        { lineNumber: 10, lineText: 'term first' },
        { lineNumber: 11, lineText: 'term second' },
        { lineNumber: 12, lineText: 'term third' },
        { lineNumber: 13, lineText: 'term fourth' }
      ]
    }]

    const { rerender } = render(<FileSearch folderPath="/folder" />)

    expect(screen.getByText('Show 1 more')).toBeInTheDocument()
    expect(screen.queryByText('term fourth')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Show 1 more' }))

    expect(mockToggleExpandedSearchResult).toHaveBeenCalledWith('/folder/src/FileExplorer.tsx')

    mockSearchState.expandedSearchResultPaths = new Set(['/folder/src/FileExplorer.tsx'])
    rerender(<FileSearch folderPath="/folder" />)

    expect(screen.getByText((_, element) => element?.textContent === 'term fourth')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument()
  })

  it('clears the search when the folder changes', () => {
    const { rerender } = render(<FileSearch folderPath="/folder" />)
    mockResetSearch.mockClear()

    rerender(<FileSearch folderPath="/other-folder" />)

    expect(mockResetSearch).toHaveBeenCalled()
  })

  it('preserves query, results, tab, and expanded state across a genuine unmount and remount with the same folder', () => {
    mockSearchState.searchFolderPath = '/folder'
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'
    mockSearchState.searchResultTab = 'content'
    mockSearchState.searchResults = [{
      filePath: '/folder/src/FileExplorer.tsx',
      matches: [
        { lineNumber: 10, lineText: 'term first' },
        { lineNumber: 11, lineText: 'term second' },
        { lineNumber: 12, lineText: 'term third' },
        { lineNumber: 13, lineText: 'term fourth' }
      ]
    }]
    mockSearchState.expandedSearchResultPaths = new Set(['/folder/src/FileExplorer.tsx'])

    const { unmount } = render(<FileSearch folderPath="/folder" />)
    mockResetSearch.mockClear()
    // A real remount (not rerender) is the only way to reproduce the bug: the mount effect
    // used to run unconditionally, so only a genuine unmount/mount cycle exercises the fix.
    unmount()
    render(<FileSearch folderPath="/folder" />)

    expect(mockResetSearch).not.toHaveBeenCalled()
    expect(screen.getByDisplayValue('term')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Content 1/i })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText((_, element) => element?.textContent === 'term fourth')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument()
  })

  it('resets search state when remounting after the folder changed while unmounted', () => {
    mockSearchState.searchFolderPath = '/folder'
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'

    const { unmount } = render(<FileSearch folderPath="/folder" />)
    mockResetSearch.mockClear()
    unmount()

    // Simulates switching the workspace folder while the search view was hidden: nothing
    // could react to that change until the view mounts again.
    render(<FileSearch folderPath="/other-folder" />)

    expect(mockResetSearch).toHaveBeenCalled()
  })

  it('does not start a new search when remounting with a query that already finished searching', async () => {
    mockSearchState.searchFolderPath = '/folder'
    mockSearchState.searchQuery = 'term'
    mockSearchState.searchLastCompletedQuery = 'term'

    const { unmount } = render(<FileSearch folderPath="/folder" />)
    unmount()
    mockSearchInRoot.mockClear()

    vi.useFakeTimers()
    try {
      render(<FileSearch folderPath="/folder" />)
      await vi.advanceTimersByTimeAsync(300)
    } finally {
      vi.useRealTimers()
    }

    expect(mockSearchInRoot).not.toHaveBeenCalled()
  })
})
