import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { focusFirstTarget } from '@/lib/focus-navigation'
import { FileExplorer } from './FileExplorer'

const mockToggleDirectory = vi.fn()
const mockSelectPath = vi.fn()
const mockTogglePathSelection = vi.fn()
const mockSelectPathRange = vi.fn()
const mockSelectAll = vi.fn()
const mockClearSelection = vi.fn()
const mockCopySelected = vi.fn()
const mockCutSelected = vi.fn()
const mockPaste = vi.fn()
const mockDuplicateSelected = vi.fn()
const mockCollapseAll = vi.fn()
const mockRefreshDirectory = vi.fn()
const mockSetRootLoadError = vi.fn()

const mockOpenFile = vi.fn()
const mockCloseFile = vi.fn()
const mockSetViewMode = vi.fn()
const mockUpdateCursorPosition = vi.fn()
const mockAddEditorTab = vi.fn()
const mockRemoveTab = vi.fn()

const mockExplorerState = {
  rootPath: null as string | null,
  expandedDirs: new Set<string>(),
  lastClickedPath: null as string | null,
  directoryContents: new Map<string, Array<{ path: string; name: string; type: 'file' | 'directory' }>>(),
  isVisible: true,
  rootLoadError: null as null | { message: string; code?: string },
  selectedPaths: new Set<string>(),
  clipboard: null as null | { action: 'copy' | 'cut'; paths: string[] }
}

vi.mock('@/stores/file-explorer-store', () => ({
  useFileExplorer: () => mockExplorerState,
  useFileExplorerActions: () => ({
    toggleDirectory: mockToggleDirectory,
    selectPath: mockSelectPath,
    togglePathSelection: mockTogglePathSelection,
    selectPathRange: mockSelectPathRange,
    selectAll: mockSelectAll,
    clearSelection: mockClearSelection,
    copySelected: mockCopySelected,
    cutSelected: mockCutSelected,
    paste: mockPaste,
    duplicateSelected: mockDuplicateSelected,
    collapseAll: mockCollapseAll,
    refreshDirectory: mockRefreshDirectory,
    setRootLoadError: mockSetRootLoadError
  }),
  useFileExplorerStore: {
    getState: vi.fn(() => ({
      expandedDirs: new Set<string>(),
      selectedPath: null,
      loadingDirs: new Set<string>(),
      lastClickedPath: null,
      clearSelection: mockClearSelection
    })),
    setState: vi.fn()
  }
}))

vi.mock('@/stores/editor-store', () => ({
  useEditorStore: {
    getState: vi.fn(() => ({
      openFile: mockOpenFile,
      openFiles: new Map(),
      closeFile: mockCloseFile,
      setViewMode: mockSetViewMode,
      updateCursorPosition: mockUpdateCursorPosition
    }))
  }
}))

vi.mock('@/stores/workspace-store', () => ({
  useWorkspaceStore: {
    getState: vi.fn(() => ({
      addEditorTab: mockAddEditorTab,
      setActiveTab: vi.fn(),
      removeTab: mockRemoveTab
    }))
  },
  editorTabId: (path: string) => 'edit-' + path
}))

vi.mock('./FileTreeNode', () => ({
  FileTreeNodeWrapper: ({ entry }: { entry: { name: string } }) => (
    <div data-testid="tree-node">{entry.name}</div>
  )
}))

vi.mock('./FileTreeContextMenu', () => ({
  FileTreeContextMenu: () => null
}))

beforeEach(() => {
  vi.clearAllMocks()
  mockOpenFile.mockResolvedValue(undefined)
  mockExplorerState.rootPath = null
  mockExplorerState.expandedDirs = new Set<string>()
  mockExplorerState.lastClickedPath = null
  mockExplorerState.directoryContents = new Map()
  mockExplorerState.isVisible = true
  mockExplorerState.rootLoadError = null
  mockExplorerState.selectedPaths = new Set<string>()
  mockExplorerState.clipboard = null
  delete (window as unknown as { __shojiPendingRevealLine?: unknown }).__shojiPendingRevealLine
})

describe('FileExplorer', () => {
  it('shows loading while root entries are unavailable', () => {
    mockExplorerState.rootPath = '/folder'

    render(<FileExplorer />)

    expect(screen.getByText('Loading...')).toBeInTheDocument()
  })

  it('shows root error state and retry action', () => {
    mockExplorerState.rootPath = '/folder'
    mockExplorerState.rootLoadError = { message: 'Permission denied', code: 'PERMISSION_DENIED' }

    render(<FileExplorer />)

    expect(screen.getByText('Failed to load folder files.')).toBeInTheDocument()
    expect(screen.getByText('Permission denied')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('retries root loading when retry is clicked', () => {
    mockExplorerState.rootPath = '/folder'
    mockExplorerState.rootLoadError = { message: 'Permission denied', code: 'PERMISSION_DENIED' }

    render(<FileExplorer />)

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(mockSetRootLoadError).toHaveBeenCalledWith(null)
    expect(mockToggleDirectory).toHaveBeenCalledWith('/folder')
  })

  it('renders tree nodes once root entries are available', () => {
    mockExplorerState.rootPath = '/folder'
    mockExplorerState.directoryContents = new Map([
      ['/folder', [
        { path: '/folder/src', name: 'src', type: 'directory' },
        { path: '/folder/index.ts', name: 'index.ts', type: 'file' }
      ]]
    ])

    render(<FileExplorer />)

    expect(screen.getAllByText('src')).not.toHaveLength(0)
    expect(screen.getAllByText('index.ts')).not.toHaveLength(0)
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
  })

  it('has no search box of its own', () => {
    mockExplorerState.rootPath = '/folder'
    mockExplorerState.directoryContents = new Map([
      ['/folder', [{ path: '/folder/index.ts', name: 'index.ts', type: 'file' }]]
    ])

    render(<FileExplorer />)

    // Search is its own sidebar view; a second entry point here would drift.
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
  })

  it('marks its root as the sidebar region focus target', () => {
    mockExplorerState.rootPath = '/folder'
    mockExplorerState.directoryContents = new Map([
      ['/folder', [{ path: '/folder/src', name: 'src', type: 'directory' }]]
    ])

    // `container` here is testing-library's own wrapper div, not the explorer's
    // own root — mirroring how the real sidebar region calls focusFirstTarget on
    // SidebarShell's wrapper, with FileExplorer's root as a descendant carrying
    // the marker rather than the element focusFirstTarget is invoked on.
    const { container } = render(<FileExplorer />)

    expect(document.activeElement).not.toBe(document.getElementById('file-explorer-panel'))

    const landed = focusFirstTarget(container)

    expect(landed).toBe(true)
    expect(document.activeElement).toBe(document.getElementById('file-explorer-panel'))
  })

  describe('h/j/k/l navigation', () => {
    function renderFocusedTree(cursorPath: string | null = null): void {
      mockExplorerState.rootPath = '/folder'
      mockExplorerState.lastClickedPath = cursorPath
      mockExplorerState.directoryContents = new Map([
        ['/folder', [
          { path: '/folder/src', name: 'src', type: 'directory' },
          { path: '/folder/readme.md', name: 'readme.md', type: 'file' }
        ]],
        ['/folder/src', [
          { path: '/folder/src/app.ts', name: 'app.ts', type: 'file' }
        ]]
      ])

      render(<FileExplorer />)
      document.getElementById('file-explorer-panel')!.focus()
    }

    it('moves the selection down the visible rows on j', () => {
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'j' })

      expect(mockSelectPath).toHaveBeenCalledWith('/folder/readme.md')
    })

    it('moves the selection up the visible rows on k', () => {
      renderFocusedTree('/folder/readme.md')

      fireEvent.keyDown(document, { key: 'k' })

      expect(mockSelectPath).toHaveBeenCalledWith('/folder/src')
    })

    it('starts at the first row on j when nothing is selected', () => {
      renderFocusedTree()

      fireEvent.keyDown(document, { key: 'j' })

      expect(mockSelectPath).toHaveBeenCalledWith('/folder/src')
    })

    it('expands a collapsed directory on l', () => {
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'l' })

      expect(mockToggleDirectory).toHaveBeenCalledWith('/folder/src')
    })

    it('collapses an expanded directory on h', () => {
      mockExplorerState.expandedDirs = new Set(['/folder', '/folder/src'])
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'h' })

      expect(mockToggleDirectory).toHaveBeenCalledWith('/folder/src')
    })

    it('moves to the parent directory on h', () => {
      mockExplorerState.expandedDirs = new Set(['/folder', '/folder/src'])
      renderFocusedTree('/folder/src/app.ts')

      fireEvent.keyDown(document, { key: 'h' })

      expect(mockSelectPath).toHaveBeenCalledWith('/folder/src')
    })

    it('does not move above the root on h', () => {
      renderFocusedTree('/folder/readme.md')

      fireEvent.keyDown(document, { key: 'h' })

      expect(mockSelectPath).not.toHaveBeenCalled()
      expect(mockToggleDirectory).not.toHaveBeenCalled()
    })

    it('opens a file as a preview on l', async () => {
      renderFocusedTree('/folder/readme.md')

      fireEvent.keyDown(document, { key: 'l' })

      await waitFor(() => {
        expect(mockOpenFile).toHaveBeenCalledWith('/folder/readme.md')
        expect(mockAddEditorTab).toHaveBeenCalledWith('/folder/readme.md', { preview: true })
      })
    })

    it('ignores the keys while focus is outside the explorer', () => {
      renderFocusedTree('/folder/src')
      document.getElementById('file-explorer-panel')!.blur()

      fireEvent.keyDown(document, { key: 'j' })

      expect(mockSelectPath).not.toHaveBeenCalled()
    })

    it('ignores the keys while the root error view replaces the tree', () => {
      mockExplorerState.rootLoadError = { message: 'Permission denied' }
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'j' })

      expect(mockSelectPath).not.toHaveBeenCalled()
    })

    it('leaves the modified keys to cross-region focus movement', () => {
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'j', altKey: true })
      fireEvent.keyDown(document, { key: 'l', ctrlKey: true })

      expect(mockSelectPath).not.toHaveBeenCalled()
      expect(mockToggleDirectory).not.toHaveBeenCalled()
    })
  })
})
