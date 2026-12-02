import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ActivityBar } from './ActivityBar'
import { SidebarShell } from './SidebarShell'
import { useSidebarView } from '@/hooks/use-sidebar-view'
import { resetAppSettingsPersistenceQueueForTests } from '@/hooks/use-app-settings'
import { useAppSettingsStore } from '@/stores/app-settings-store'
import { useFileSearchStore } from '@/stores/file-search-store'
import { DEFAULT_APP_SETTINGS } from '@/types/settings'
import type { SidebarViewFolder } from '@/sidebar-views'
import type { FileSearchResult } from '@shared/types/filesystem.types'

interface SearchBatchEvent {
  searchId: string
  results: FileSearchResult[]
  truncated: boolean
}

interface SearchDoneEvent {
  searchId: string
  error?: string
  truncated: boolean
  scannedFiles: number
  failedFiles: number
}

const { mockFilesystemApi, mockPersistenceApi, mockEditor, mockWorkspace, streamListeners } =
  vi.hoisted(() => {
    const streamListeners: {
      batch: ((event: SearchBatchEvent) => void) | null
      done: ((event: SearchDoneEvent) => void) | null
    } = { batch: null, done: null }

    return {
      streamListeners,
      mockFilesystemApi: {
        searchContentStreamStart: vi.fn(),
        searchContentStreamCancel: vi.fn(),
        searchFileNames: vi.fn(),
        // The store subscribes once per module lifetime, so the listeners are
        // captured here and must survive the per-test mock resets.
        onSearchContentBatch: vi.fn((listener: (event: SearchBatchEvent) => void) => {
          streamListeners.batch = listener
          return () => undefined
        }),
        onSearchContentDone: vi.fn((listener: (event: SearchDoneEvent) => void) => {
          streamListeners.done = listener
          return () => undefined
        })
      },
      mockPersistenceApi: {
        write: vi.fn(),
        writeDebounced: vi.fn()
      },
      mockEditor: {
        openFile: vi.fn(),
        setViewMode: vi.fn(),
        updateCursorPosition: vi.fn()
      },
      mockWorkspace: {
        addEditorTab: vi.fn()
      }
    }
  })

vi.mock('@/lib/api', () => ({
  filesystemApi: mockFilesystemApi,
  persistenceApi: mockPersistenceApi
}))

vi.mock('@/stores/editor-store', () => ({
  useEditorStore: { getState: () => mockEditor }
}))

vi.mock('@/stores/workspace-store', () => ({
  useWorkspaceStore: { getState: () => mockWorkspace }
}))

// The other views and the folders list have their own suites; stubbing them
// keeps this one about switching to and from the search view.
vi.mock('@/components/file-explorer/FileExplorer', () => ({
  FileExplorer: () => <div data-testid="file-explorer-stub" />
}))

vi.mock('@/components/git/GitSidebar', () => ({
  GitSidebar: () => <div data-testid="git-sidebar-stub" />
}))

vi.mock('./FoldersSection', () => ({
  FoldersSection: () => <div data-testid="folders-section-stub" />
}))

const FOLDER_A: SidebarViewFolder = {
  id: 'a',
  name: 'A',
  color: 'blue',
  path: '/workspace/a',
  gitBranch: 'main',
  isActive: true
}

const FOLDER_B: SidebarViewFolder = { ...FOLDER_A, id: 'b', name: 'B', path: '/workspace/b' }

/** FileSearch waits this long after typing before it starts a scan. */
const LONGEST_SEARCH_DEBOUNCE_MS = 180

const APP_FILE = '/workspace/a/src/app.ts'
const NEEDLE_FILE = '/workspace/a/src/needle.ts'

/**
 * Mirrors how WorkspaceLayout composes the sidebar (activity bar plus the one
 * shell showing the active view), without the rest of the layout's surface.
 */
function SidebarHarness({ folder }: { folder: SidebarViewFolder }): React.JSX.Element {
  const { views, activeView, isOpen, selectView } = useSidebarView()
  return (
    <>
      <ActivityBar
        views={views}
        activeViewId={isOpen ? activeView.id : null}
        onSelectView={(id) => void selectView(id)}
        getShortcutLabel={() => undefined}
      />
      {isOpen && <SidebarShell view={activeView} folder={folder} onNewFolder={() => undefined} />}
    </>
  )
}

function searchBox(): HTMLElement {
  return screen.getByRole('textbox', { name: 'Search files and content' })
}

function resultTab(name: RegExp): HTMLElement {
  return within(screen.getByRole('tablist', { name: 'Search result types' })).getByRole('tab', {
    name
  })
}

async function openSearchView(): Promise<void> {
  fireEvent.click(screen.getByTestId('activity-bar-search'))
  await screen.findByRole('textbox', { name: 'Search files and content' })
}

async function switchToExplorer(): Promise<void> {
  fireEvent.click(screen.getByTestId('activity-bar-explorer'))
  await screen.findByTestId('file-explorer-stub')
}

/** Types a query and plays back what the native search stream would report. */
async function searchFor(query: string): Promise<void> {
  fireEvent.change(searchBox(), { target: { value: query } })
  await waitFor(() => expect(mockFilesystemApi.searchContentStreamStart).toHaveBeenCalled())
  const [searchId] = mockFilesystemApi.searchContentStreamStart.mock.calls.at(-1) as [string]
  await waitFor(() => expect(mockFilesystemApi.searchFileNames).toHaveBeenCalled())

  act(() => {
    streamListeners.batch?.({
      searchId,
      truncated: false,
      results: [
        {
          filePath: APP_FILE,
          matches: [
            { lineNumber: 3, lineText: 'const needle = 1' },
            { lineNumber: 10, lineText: 'needle += 1' },
            { lineNumber: 21, lineText: 'log(needle)' },
            { lineNumber: 42, lineText: 'return needle' }
          ]
        }
      ]
    })
    streamListeners.done?.({ searchId, truncated: false, scannedFiles: 12, failedFiles: 0 })
  })

  await screen.findByText('4 hits')
}

beforeEach(() => {
  localStorage.clear()
  resetAppSettingsPersistenceQueueForTests()

  mockFilesystemApi.searchContentStreamStart.mockReset().mockResolvedValue({ success: true })
  mockFilesystemApi.searchContentStreamCancel.mockReset().mockResolvedValue({ success: true })
  mockFilesystemApi.searchFileNames
    .mockReset()
    .mockResolvedValue({ success: true, data: { files: [NEEDLE_FILE] } })
  mockPersistenceApi.write.mockReset().mockResolvedValue({ success: true })
  mockPersistenceApi.writeDebounced.mockReset().mockResolvedValue({ success: true })
  mockEditor.openFile.mockReset().mockResolvedValue(undefined)
  mockEditor.setViewMode.mockReset()
  mockEditor.updateCursorPosition.mockReset()
  mockWorkspace.addEditorTab.mockReset()

  useAppSettingsStore.setState({
    settings: { ...DEFAULT_APP_SETTINGS, sidebarVisible: true, sidebarView: 'explorer' }
  })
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

afterEach(() => {
  cleanup()
})

describe('sidebar search view', () => {
  it('opens the search view from the activity bar in place of the explorer', async () => {
    render(<SidebarHarness folder={FOLDER_A} />)
    expect(screen.getByTestId('file-explorer-stub')).toBeInTheDocument()

    await openSearchView()

    expect(screen.queryByTestId('file-explorer-stub')).not.toBeInTheDocument()
    expect(screen.getByTestId('activity-bar-search')).toHaveAttribute('aria-pressed', 'true')
    expect(useAppSettingsStore.getState().settings.sidebarView).toBe('search')
  })

  it('searches the active folder and lists both content and file-name matches', async () => {
    render(<SidebarHarness folder={FOLDER_A} />)
    await openSearchView()

    await searchFor('needle')

    expect(mockFilesystemApi.searchContentStreamStart).toHaveBeenCalledWith(
      expect.any(String),
      '/workspace/a',
      'needle'
    )
    expect(resultTab(/Content/)).toHaveTextContent('1')
    expect(resultTab(/Files/)).toHaveTextContent('1')

    fireEvent.click(resultTab(/Files/))

    expect(screen.getByTitle(NEEDLE_FILE)).toBeInTheDocument()
  })

  it('opens a content match at its line', async () => {
    render(<SidebarHarness folder={FOLDER_A} />)
    await openSearchView()
    await searchFor('needle')

    fireEvent.click(screen.getByRole('button', { name: /10\s*needle \+= 1/ }))

    await waitFor(() =>
      expect(mockEditor.updateCursorPosition).toHaveBeenCalledWith(APP_FILE, 10, 1)
    )
    expect(mockEditor.openFile).toHaveBeenCalledWith(APP_FILE)
    expect(mockWorkspace.addEditorTab).toHaveBeenCalledWith(APP_FILE)
  })

  it('keeps results, the selected tab and expanded matches across a view switch', async () => {
    render(<SidebarHarness folder={FOLDER_A} />)
    await openSearchView()
    await searchFor('needle')
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 more' }))
    fireEvent.click(resultTab(/Files/))
    const searchesBeforeSwitch = mockFilesystemApi.searchContentStreamStart.mock.calls.length

    await switchToExplorer()
    await openSearchView()

    expect(searchBox()).toHaveValue('needle')
    expect(resultTab(/Files/)).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(resultTab(/Content/))
    expect(screen.getByRole('button', { name: /42\s*return needle/ })).toBeInTheDocument()
    // Coming back must show the finished results, not kick off a fresh scan. A
    // rescan would only start once the input debounce elapses, so wait it out.
    await act(() => new Promise((resolve) => setTimeout(resolve, LONGEST_SEARCH_DEBOUNCE_MS + 50)))
    expect(mockFilesystemApi.searchContentStreamStart).toHaveBeenCalledTimes(searchesBeforeSwitch)
  })

  it('clears the results when the active folder changes', async () => {
    const { rerender } = render(<SidebarHarness folder={FOLDER_A} />)
    await openSearchView()
    await searchFor('needle')

    rerender(<SidebarHarness folder={FOLDER_B} />)

    await waitFor(() => expect(searchBox()).toHaveValue(''))
    expect(screen.queryByText('4 hits')).not.toBeInTheDocument()
  })

  it('restores the search view width after the app restarts', async () => {
    const firstLaunch = render(<SidebarHarness folder={FOLDER_A} />)
    await openSearchView()
    const handle = screen.getByRole('separator', { name: 'Resize sidebar' })
    const defaultWidth = Number(handle.getAttribute('aria-valuenow'))

    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    const resizedWidth = Number(handle.getAttribute('aria-valuenow'))
    expect(resizedWidth).toBeGreaterThan(defaultWidth)
    firstLaunch.unmount()
    // A restart starts from whatever settings were last written, not from the
    // in-memory store this test has been mutating.
    const [, persistedSettings] = mockPersistenceApi.writeDebounced.mock.calls.at(-1) as [
      string,
      typeof DEFAULT_APP_SETTINGS
    ]
    useAppSettingsStore.setState({ settings: persistedSettings })

    render(<SidebarHarness folder={FOLDER_A} />)

    expect(screen.getByRole('separator', { name: 'Resize sidebar' })).toHaveAttribute(
      'aria-valuenow',
      String(resizedWidth)
    )
    expect(searchBox()).toBeInTheDocument()
  })
})
