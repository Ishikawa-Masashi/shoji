import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TooltipProvider } from '@/components/ui/tooltip'
import WorkspaceLayout from './WorkspaceLayout'
import { useFileExplorerStore } from '@/stores/file-explorer-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type { SplitNode } from '@/types/workspace.types'
import type { Folder, Terminal, FolderColor } from '@/types/folder'

function createFolder(id: string, path: string, color: FolderColor): Folder {
  return {
    id,
    name: id.toUpperCase(),
    color,
    path,
    gitBranch: 'main',
    isActive: true
  }
}

// Mock the store hooks
const mockAddFolderFromPicker = vi.fn(() => Promise.resolve())
const mockUseFoldersLoaded = vi.fn(() => true)
const mockUseFolders = vi.fn((): Folder[] => [])
const mockUseActiveFolder = vi.fn((): Folder | null => null)
const mockUseActiveFolderId = vi.fn((): string => '')
const mockUseFolderActions = vi.fn(() => ({
  selectFolder: vi.fn(),
  addFolder: vi.fn(),
  updateFolder: vi.fn(),
  deleteFolder: vi.fn(),
  archiveFolder: vi.fn(),
  restoreFolder: vi.fn(),
  reorderFolders: vi.fn()
}))

const mockUseTerminals = vi.fn((): Terminal[] => [])
const mockUseAllTerminals = vi.fn((): Terminal[] => [])
const mockUseActiveTerminal = vi.fn((): Terminal | null => null)
const mockUseActiveTerminalId = vi.fn((): string => '')
const mockUseTerminalActions = vi.fn(() => ({
  selectTerminal: vi.fn(),
  addTerminal: vi.fn(),
  closeTerminal: vi.fn(),
  renameTerminal: vi.fn(),
  reorderTerminals: vi.fn(),
  setTerminalPtyId: vi.fn(),
  clearTerminalPtyId: vi.fn()
}))

vi.mock('@/stores/folder-store', () => ({
  useFoldersLoaded: () => mockUseFoldersLoaded(),
  useFolders: () => mockUseFolders(),
  useActiveFolder: () => mockUseActiveFolder(),
  useActiveFolderId: () => mockUseActiveFolderId(),
  useFolderActions: () => mockUseFolderActions()
}))

vi.mock('@/stores/terminal-store', () => {
  const mockState = { terminals: [] }
  const useTerminalStore = Object.assign(
    vi.fn((selector) => selector(mockState)),
    { getState: vi.fn(() => mockState) }
  )
  return {
    useTerminalStore,
    useTerminals: () => mockUseTerminals(),
    useAllTerminals: () => mockUseAllTerminals(),
    useActiveTerminal: () => mockUseActiveTerminal(),
    useActiveTerminalId: () => mockUseActiveTerminalId(),
    useTerminalActions: () => mockUseTerminalActions()
  }
})

vi.mock('@/stores/app-settings-store', () => ({
  useTerminalFontSize: vi.fn(() => 14),
  useTerminalFontFamily: vi.fn(() => 'monospace'),
  useTerminalBufferSize: vi.fn(() => 10000),
  useDefaultShell: vi.fn(() => 'bash'),
  useMaxTerminalsPerFolder: vi.fn(() => 10),
  useConfirmTerminalClose: vi.fn(() => true),
  useUpdateAppSetting: vi.fn(() => vi.fn()),
  useDefaultFolderColor: vi.fn(() => 'blue'),
  useAppSettings: vi.fn(() => ({
    sidebarVisible: true,
    rightSidebarVisible: false,
    sidebarView: 'explorer'
  })),
  useAppSettingsStore: {
    getState: vi.fn(() => ({
      settings: {
        sidebarVisible: true,
        rightSidebarVisible: false,
        sidebarView: 'explorer'
      }
    }))
  }
}))

vi.mock('@/stores/keyboard-shortcuts-store', async () => {
  const actual = await vi.importActual<typeof import('@/stores/keyboard-shortcuts-store')>(
    '@/stores/keyboard-shortcuts-store'
  )

  const shortcuts = {
    commandPalette: { customKey: 'ctrl+k', defaultKey: 'ctrl+k' },
    commandPaletteAlt: { customKey: 'ctrl+shift+p', defaultKey: 'ctrl+shift+p' },
    terminalSearch: { customKey: 'ctrl+f', defaultKey: 'ctrl+f' },
    commandHistory: { customKey: 'ctrl+r', defaultKey: 'ctrl+r' },
    newFolder: { customKey: 'ctrl+n', defaultKey: 'ctrl+n' },
    newTerminal: { customKey: 'ctrl+t', defaultKey: 'ctrl+t' },
    nextTerminal: { customKey: 'ctrl+pagedown', defaultKey: 'ctrl+pagedown' },
    prevTerminal: { customKey: 'ctrl+pageup', defaultKey: 'ctrl+pageup' },
    zoomIn: { customKey: 'ctrl+=', defaultKey: 'ctrl+=' },
    zoomOut: { customKey: 'ctrl+-', defaultKey: 'ctrl+-' },
    zoomReset: { customKey: 'ctrl+0', defaultKey: 'ctrl+0' },
    sidebarToggle: { customKey: 'ctrl+b', defaultKey: 'ctrl+b' },
    closeTab: { customKey: 'ctrl+w', defaultKey: 'ctrl+w' },
    saveFile: { customKey: 'ctrl+s', defaultKey: 'ctrl+s' },
    toggleFileExplorer: { customKey: 'ctrl+shift+e', defaultKey: 'ctrl+shift+e' },
    toggleFiler: { customKey: 'ctrl+shift+d', defaultKey: 'ctrl+shift+d' },
    toggleSourceControl: { customKey: 'ctrl+shift+g', defaultKey: 'ctrl+shift+g' },
    newBrowserTab: { customKey: 'ctrl+shift+n', defaultKey: 'ctrl+shift+n' }
  }

  return {
    ...actual,
    useKeyboardShortcutsStore: vi.fn((selector?: (state: { shortcuts: typeof shortcuts }) => unknown) => {
      const state = { shortcuts }
      return selector ? selector(state) : state
    }),
    matchesShortcut: actual.matchesShortcut
  }
})

// Mock hooks
vi.mock('@/hooks/use-snapshots', () => ({
  useCreateSnapshot: vi.fn(() => vi.fn().mockResolvedValue(undefined)),
  useSnapshotLoader: vi.fn()
}))

vi.mock('@/hooks/use-recent-commands', () => ({
  useRecentCommandsLoader: vi.fn(),
  useRecentCommandIds: vi.fn(() => []),
  useSaveRecentCommand: vi.fn()
}))

vi.mock('@/hooks/use-command-history', () => ({
  useCommandHistoryLoader: vi.fn(),
  useAddCommand: vi.fn(() => vi.fn()),
  useCommandHistory: vi.fn(() => []),
  useAllCommandHistory: vi.fn(() => [])
}))

const {
  mockUpdatePanelVisibility,
  mockUpdateAppSetting,
  mockWaitForPendingAppSettingsPersistence
} = vi.hoisted(() => ({
  mockUpdatePanelVisibility: vi.fn(() => Promise.resolve()),
  mockUpdateAppSetting: vi.fn(() => Promise.resolve()),
  mockWaitForPendingAppSettingsPersistence: vi.fn(() => Promise.resolve())
}))

vi.mock('@/hooks/use-app-settings', () => ({
  useUpdateAppSetting: vi.fn(() => mockUpdateAppSetting),
  useUpdatePanelVisibility: vi.fn(() => mockUpdatePanelVisibility),
  waitForPendingAppSettingsPersistence: mockWaitForPendingAppSettingsPersistence
}))

vi.mock('@/hooks/use-add-folder', () => ({
  useAddFolder: () => mockAddFolderFromPicker
}))

vi.mock('@/hooks/use-file-watcher', () => ({
  useFileWatcher: vi.fn()
}))

vi.mock('@/hooks/use-editor-persistence', () => ({
  useEditorPersistence: vi.fn(),
  persistState: vi.fn()
}))

vi.mock('@/components/file-explorer/FileExplorer', () => ({
  FileExplorer: () => <div data-testid="file-explorer" />
}))

// Mock the active Tauri API seam used by WorkspaceLayout and nested components.
const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    keyboard: {
      onShortcut: vi.fn((_callback: () => Promise<boolean>) => vi.fn())
    },
    shell: {
      getAvailableShells: vi.fn().mockResolvedValue({ success: true, data: { default: null, available: [] } })
    },
    terminal: {
      getGitBranch: vi.fn().mockResolvedValue({ success: true, data: 'main' }),
      getGitStatus: vi.fn().mockResolvedValue({ success: true, data: { hasChanges: false } }),
      onData: vi.fn(() => vi.fn()),
      onTitleChange: vi.fn(() => vi.fn()),
      onExit: vi.fn(() => vi.fn()),
      spawn: vi.fn().mockResolvedValue({ success: true, data: 'mock-pty-id' }),
      resize: vi.fn().mockResolvedValue({ success: true }),
      kill: vi.fn().mockResolvedValue({ success: true }),
      write: vi.fn().mockResolvedValue({ success: true })
    },
    filesystem: {
      onFileChanged: vi.fn(() => vi.fn()),
      onFileCreated: vi.fn(() => vi.fn()),
      onFileDeleted: vi.fn(() => vi.fn()),
      watchDirectory: vi.fn().mockResolvedValue({ success: true }),
      unwatchDirectory: vi.fn().mockResolvedValue({ success: true }),
      readDirectory: vi.fn().mockResolvedValue({ success: true, data: [] })
    },
    system: {
      getHomeDirectory: vi.fn().mockResolvedValue({ success: true, data: '/home/user' }),
      getAvailableShells: vi.fn().mockResolvedValue({ success: true, data: [] })
    },
    persistence: {
      writeDebounced: vi.fn(() => Promise.resolve({ success: true, data: undefined })),
      read: vi.fn(() => Promise.resolve({ success: true, data: null })),
      write: vi.fn(() => Promise.resolve({ success: true, data: undefined })),
      delete: vi.fn(() => Promise.resolve({ success: true, data: undefined })),
      flushPendingWrites: vi.fn(() => Promise.resolve({ success: true, data: undefined }))
    },
    window: {
      minimize: vi.fn(),
      toggleMaximize: vi.fn().mockResolvedValue({ success: true, data: false }),
      close: vi.fn(),
      onMaximizeChange: vi.fn(() => vi.fn()),
      onCloseRequested: vi.fn<(callback: () => Promise<boolean>) => () => void>((_callback) => vi.fn()),
      respondToClose: vi.fn()
    },
    clipboard: {
      readText: vi.fn().mockResolvedValue({ success: true, data: '' }),
      writeText: vi.fn().mockResolvedValue({ success: true })
    },
    dialog: {
      selectDirectory: vi.fn(),
      selectFile: vi.fn(),
      saveFile: vi.fn(),
      showConfirm: vi.fn(),
      showMessage: vi.fn()
    },
    visibility: {
      setVisibilityState: vi.fn()
    },
    session: {
      save: vi.fn(),
      restore: vi.fn(),
      clear: vi.fn(),
      flush: vi.fn(),
      hasSession: vi.fn()
    },
    dataMigration: {
      getVersion: vi.fn(),
      getSchemaInfo: vi.fn(),
      getHistory: vi.fn(),
      getRegistered: vi.fn(),
      runMigration: vi.fn(),
      rollback: vi.fn()
    },
    addRendererRef: vi.fn(),
    removeRendererRef: vi.fn(),
    hasActiveTerminalSessions: vi.fn()
  }
}))

vi.mock('@/lib/api', () => ({
  keyboardApi: mockApi.keyboard,
  shellApi: mockApi.shell,
  terminalApi: mockApi.terminal,
  filesystemApi: mockApi.filesystem,
  systemApi: mockApi.system,
  persistenceApi: mockApi.persistence,
  windowApi: mockApi.window,
  clipboardApi: mockApi.clipboard,
  dialogApi: mockApi.dialog,
  visibilityApi: mockApi.visibility,
  sessionApi: mockApi.session,
  dataMigrationApi: mockApi.dataMigration,
  addRendererRef: mockApi.addRendererRef,
  removeRendererRef: mockApi.removeRendererRef,
  hasActiveTerminalSessions: mockApi.hasActiveTerminalSessions,
  tauriUpdaterApi: {},
  tauriVersionSkipService: {}
}))

beforeEach(() => {
  vi.stubGlobal('api', mockApi)
  // Reset mocks
  mockUseFoldersLoaded.mockReturnValue(true)
  mockUseFolders.mockReturnValue([])
  mockUseActiveFolder.mockReturnValue(null)
  mockUseActiveFolderId.mockReturnValue('')
  mockUseTerminals.mockReturnValue([])
  mockUseAllTerminals.mockReturnValue([])
  mockUseActiveTerminal.mockReturnValue(null)
  mockUseActiveTerminalId.mockReturnValue('')
  mockUpdatePanelVisibility.mockReset()
  mockWaitForPendingAppSettingsPersistence.mockReset()
  useFileExplorerStore.setState({})
  mockApi.filesystem.watchDirectory.mockReset()
  mockApi.filesystem.unwatchDirectory.mockReset()
  mockApi.filesystem.watchDirectory.mockResolvedValue({ success: true })
  mockApi.persistence.flushPendingWrites.mockReset()
  mockApi.persistence.flushPendingWrites.mockResolvedValue({ success: true, data: undefined })
  mockApi.window.onCloseRequested.mockReset()
  mockApi.window.onCloseRequested.mockImplementation(() => vi.fn())
  mockApi.window.respondToClose.mockReset()
})

afterEach(() => {
  vi.clearAllTimers()
})

// Helper to render with router
const renderWithRouter = (initialEntries = ['/']) => {
  return render(
    <TooltipProvider>
      <MemoryRouter initialEntries={initialEntries}>
        <WorkspaceLayout />
      </MemoryRouter>
    </TooltipProvider>
  )
}

describe('WorkspaceLayout - Empty States', () => {
	beforeEach(() => {
		useWorkspaceStore.getState().resetLayout()
	})
  describe('No Folders Empty State', () => {
    beforeEach(() => {
      // Ensure no folders
      mockUseFolders.mockReturnValue([])
      mockUseActiveFolder.mockReturnValue(null)
      mockUseActiveFolderId.mockReturnValue('')
    })

    it('should render no folders empty state when folders array is empty', () => {
      renderWithRouter()

      expect(screen.getByText('No Folders Yet')).toBeInTheDocument()
      expect(
        screen.getByText('Create your first folder to organize your terminals, snapshots, and commands')
      ).toBeInTheDocument()
    })

    it('should show descriptive message about creating first folder', () => {
      renderWithRouter()

      const description = screen.getByText(
        'Create your first folder to organize your terminals, snapshots, and commands'
      )
      expect(description).toBeInTheDocument()
      expect(description.tagName).toBe('P')
    })

    it('should have a button to create first folder', () => {
      renderWithRouter()

      const button = screen.getByText('Create Your First Folder')
      expect(button).toBeInTheDocument()
      expect(button.tagName).toBe('BUTTON')
    })

    it('opens the folder picker from the empty state', () => {
      renderWithRouter()

      fireEvent.click(screen.getByText('Create Your First Folder'))

      // Every way of adding a folder goes through the one picker
      expect(mockAddFolderFromPicker).toHaveBeenCalled()
    })

    it('should not show terminal-related elements when no folders', () => {
      renderWithRouter()

      expect(screen.queryByText('No Terminals Yet')).not.toBeInTheDocument()
      expect(screen.queryByText('Create Your First Terminal')).not.toBeInTheDocument()
    })
  })

  describe('Empty Workspace Pane State', () => {
    beforeEach(() => {
      // Set up a folder but no terminals/tabs
      mockUseFolders.mockReturnValue([
        {
          id: '1',
          name: 'Test Folder',
          color: 'blue',
          path: '/test/folder',
          gitBranch: 'main',
          isActive: true
        }
      ])
      mockUseActiveFolder.mockReturnValue({
        id: '1',
        name: 'Test Folder',
        color: 'blue',
        path: '/test/folder',
        gitBranch: 'main',
        isActive: true
      })
      mockUseActiveFolderId.mockReturnValue('1')
      mockUseTerminals.mockReturnValue([])
      mockUseAllTerminals.mockReturnValue([])
      mockUseActiveTerminal.mockReturnValue(null)
      mockUseActiveTerminalId.mockReturnValue('')
    })

    it('should render empty pane hint when folder exists but has no tabs', () => {
      renderWithRouter()

      expect(screen.getByText('Drag a tab or file here')).toBeInTheDocument()
    })

    it('should not offer a pane-level new terminal action', () => {
      renderWithRouter()

      // Terminals are opened from the terminal panel only
      expect(screen.queryByTitle('Open terminal menu')).not.toBeInTheDocument()
    })

    it('should not show legacy terminal empty-state CTA', () => {
      renderWithRouter()

      expect(screen.queryByText('No Terminals Yet')).not.toBeInTheDocument()
      expect(screen.queryByText('Create Your First Terminal')).not.toBeInTheDocument()
    })

    it('should not show no folders empty state when folder exists', () => {
      renderWithRouter()

      expect(screen.queryByText('No Folders Yet')).not.toBeInTheDocument()
    })
  })

  describe('Empty State Styling', () => {
    it('should center no folders empty state', () => {
      mockUseFolders.mockReturnValue([])
      mockUseActiveFolder.mockReturnValue(null)
      mockUseActiveFolderId.mockReturnValue('')

      renderWithRouter()

      const emptyStateContainer = screen.getByText('No Folders Yet').closest('div')?.parentElement
      expect(emptyStateContainer?.className).toContain('items-center')
      expect(emptyStateContainer?.className).toContain('justify-center')
    })

    it('should center empty pane hint in workspace area', () => {
      mockUseFolders.mockReturnValue([
        {
          id: '1',
          name: 'Test Folder',
          color: 'blue',
          path: '/test/folder',
          gitBranch: 'main',
          isActive: true
        }
      ])
      mockUseActiveFolder.mockReturnValue({
        id: '1',
        name: 'Test Folder',
        color: 'blue',
        path: '/test/folder',
        gitBranch: 'main',
        isActive: true
      })
      mockUseActiveFolderId.mockReturnValue('1')
      mockUseTerminals.mockReturnValue([])
      mockUseAllTerminals.mockReturnValue([])
      mockUseActiveTerminal.mockReturnValue(null)
      mockUseActiveTerminalId.mockReturnValue('')

      renderWithRouter()

      const emptyHint = screen.getByText('Drag a tab or file here')
      const emptyStateContainer = emptyHint.closest('div')
      expect(emptyStateContainer?.className).toContain('items-center')
      expect(emptyStateContainer?.className).toContain('justify-center')
    })

    it('should apply correct text styling to titles', () => {
      mockUseFolders.mockReturnValue([])
      mockUseActiveFolder.mockReturnValue(null)
      mockUseActiveFolderId.mockReturnValue('')

      renderWithRouter()

      const title = screen.getByText('No Folders Yet')
      expect(title.className).toContain('text-xl')
      expect(title.className).toContain('font-semibold')
    })

    it('should apply muted styling to descriptions', () => {
      mockUseFolders.mockReturnValue([])
      mockUseActiveFolder.mockReturnValue(null)
      mockUseActiveFolderId.mockReturnValue('')

      renderWithRouter()

      const description = screen.getByText(
        /Create your first folder to organize your terminals/
      )
      expect(description.className).toContain('text-muted-foreground')
    })
  })

  describe('Pane fullscreen mode', () => {
    beforeEach(() => {
      const folder = createFolder('a', '/workspace/a', 'blue')
      mockUseFolders.mockReturnValue([folder])
      mockUseActiveFolder.mockReturnValue(folder)
      mockUseActiveFolderId.mockReturnValue('a')
      mockUseTerminals.mockReturnValue([])
      mockUseAllTerminals.mockReturnValue([])
      mockUseActiveTerminal.mockReturnValue(null)
      mockUseActiveTerminalId.mockReturnValue('')

      const workspace = useWorkspaceStore.getState()
      workspace.resetLayout()
      workspace.addEditorTab('/workspace/a/src/a.ts')
      const leftPaneId = useWorkspaceStore.getState().activePaneId
      workspace.splitPane(
        leftPaneId,
        'horizontal',
        { type: 'editor', id: 'edit-/workspace/a/src/b.ts', filePath: '/workspace/a/src/b.ts', preview: false },
        'right'
      )
    })

    it('renders only the fullscreened leaf while fullscreen mode is active', () => {
      const root = useWorkspaceStore.getState().root
      expect(root.type).toBe('split')
      const split = root as SplitNode
      const fullscreenPaneId = split.children[1]!.id

      useWorkspaceStore.getState().togglePaneFullscreen(fullscreenPaneId)

      renderWithRouter()

      expect(screen.getByText('b.ts')).toBeInTheDocument()
      expect(screen.queryByText('a.ts')).not.toBeInTheDocument()
      expect(screen.getByTitle('Restore pane layout')).toBeInTheDocument()
    })

    it('returns to the multi-pane layout after exiting fullscreen mode', () => {
      const root = useWorkspaceStore.getState().root
      expect(root.type).toBe('split')
      const split = root as SplitNode
      const fullscreenPaneId = split.children[1]!.id

      useWorkspaceStore.getState().togglePaneFullscreen(fullscreenPaneId)
      const view = renderWithRouter()

      fireEvent.click(screen.getByTitle('Restore pane layout'))
      view.rerender(
        <TooltipProvider>
          <MemoryRouter initialEntries={['/']}>
            <WorkspaceLayout />
          </MemoryRouter>
        </TooltipProvider>
      )

      expect(screen.getByText('a.ts')).toBeInTheDocument()
      expect(screen.getByText('b.ts')).toBeInTheDocument()
      expect(screen.queryByTitle('Restore pane layout')).not.toBeInTheDocument()
    })
  })

  describe('Transitions Between States', () => {
    it('should show no folders state when no folders exist', () => {
      mockUseFolders.mockReturnValue([])
      mockUseActiveFolder.mockReturnValue(null)
      mockUseActiveFolderId.mockReturnValue('')

      renderWithRouter()

      expect(screen.getByText('No Folders Yet')).toBeInTheDocument()
      expect(screen.queryByText('No Terminals Yet')).not.toBeInTheDocument()
    })

    it('should show empty pane hint when folder exists but has no tabs', () => {
      mockUseFolders.mockReturnValue([
        {
          id: '1',
          name: 'Test Folder',
          color: 'blue',
          path: '/test/folder',
          gitBranch: 'main',
          isActive: true
        }
      ])
      mockUseActiveFolder.mockReturnValue({
        id: '1',
        name: 'Test Folder',
        color: 'blue',
        path: '/test/folder',
        gitBranch: 'main',
        isActive: true
      })
      mockUseActiveFolderId.mockReturnValue('1')
      mockUseTerminals.mockReturnValue([])
      mockUseAllTerminals.mockReturnValue([])
      mockUseActiveTerminal.mockReturnValue(null)
      mockUseActiveTerminalId.mockReturnValue('')

      renderWithRouter()

      expect(screen.queryByText('No Folders Yet')).not.toBeInTheDocument()
      expect(screen.getByText('Drag a tab or file here')).toBeInTheDocument()
    })

    it('should not show empty states when terminals exist', () => {
      mockUseFolders.mockReturnValue([
        {
          id: '1',
          name: 'Test Folder',
          color: 'blue',
          path: '/test/folder',
          gitBranch: 'main',
          isActive: true
        }
      ])
      mockUseActiveFolder.mockReturnValue({
        id: '1',
        name: 'Test Folder',
        color: 'blue',
        path: '/test/folder',
        gitBranch: 'main',
        isActive: true
      })
      mockUseActiveFolderId.mockReturnValue('1')
      mockUseTerminals.mockReturnValue([
        {
          id: 'terminal-1',
          folderId: '1',
          name: 'Terminal 1',
          shell: 'bash',
          cwd: '/test/folder'
        }
      ])
      mockUseAllTerminals.mockReturnValue([
        {
          id: 'terminal-1',
          folderId: '1',
          name: 'Terminal 1',
          shell: 'bash',
          cwd: '/test/folder'
        }
      ])
      mockUseActiveTerminal.mockReturnValue({
        id: 'terminal-1',
        folderId: '1',
        name: 'Terminal 1',
        shell: 'bash',
        cwd: '/test/folder'
      })
      mockUseActiveTerminalId.mockReturnValue('terminal-1')

      renderWithRouter()

      expect(screen.queryByText('No Folders Yet')).not.toBeInTheDocument()
      expect(screen.queryByText('No Terminals Yet')).not.toBeInTheDocument()
    })
  })

  describe('Keyboard panel visibility shortcuts', () => {
    beforeEach(() => {
      const folder = createFolder('a', '/workspace/a', 'blue')
      mockUseFolders.mockReturnValue([folder])
      mockUseActiveFolder.mockReturnValue(folder)
      mockUseActiveFolderId.mockReturnValue('a')
      mockUseTerminals.mockReturnValue([])
      mockUseAllTerminals.mockReturnValue([])
      mockUseActiveTerminal.mockReturnValue(null)
      mockUseActiveTerminalId.mockReturnValue('')
    })

    it('collapses the open sidebar with Ctrl+B and persists globally', () => {
      renderWithRouter()

      fireEvent.keyDown(window, { key: 'b', ctrlKey: true })

      // Ctrl+B owns open/close; it never changes which view the sidebar shows.
      expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', false)
    })

    it('switches the sidebar view with Ctrl+Shift+G and persists globally', () => {
      renderWithRouter()

      fireEvent.keyDown(window, { key: 'G', ctrlKey: true, shiftKey: true })

      // One setting names the view, so switching is a single write
      expect(mockUpdateAppSetting).toHaveBeenCalledWith('sidebarView', 'git')
    })

    it('does not toggle panel shortcuts when focus is in input', () => {
      renderWithRouter()

      const input = document.createElement('input')
      document.body.appendChild(input)
      input.focus()

      fireEvent.keyDown(input, { key: 'b', ctrlKey: true })
      fireEvent.keyDown(input, { key: 'B', ctrlKey: true, shiftKey: true })

      expect(mockUpdatePanelVisibility).not.toHaveBeenCalled()

      document.body.removeChild(input)
    })

    it('treats xterm textarea focus as terminal focus for sidebar shortcuts', () => {
      renderWithRouter()

      const terminalRoot = document.createElement('div')
      terminalRoot.className = 'xterm'
      const textarea = document.createElement('textarea')
      terminalRoot.appendChild(textarea)
      document.body.appendChild(terminalRoot)
      textarea.focus()

      fireEvent.keyDown(textarea, { key: 'b', ctrlKey: true })

      expect(mockUpdatePanelVisibility).toHaveBeenCalledTimes(1)
      expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', false)

      document.body.removeChild(terminalRoot)
    })

    it('blocks view-switch shortcuts in the terminal but keeps the sidebar toggle global', () => {
      renderWithRouter()

      const terminalRoot = document.createElement('div')
      terminalRoot.className = 'xterm'
      const textarea = document.createElement('textarea')
      terminalRoot.appendChild(textarea)
      document.body.appendChild(terminalRoot)
      textarea.focus()

      // Switching views would steal a key the shell may want
      mockUpdatePanelVisibility.mockClear()
      fireEvent.keyDown(textarea, { key: 'G', ctrlKey: true, shiftKey: true })
      expect(mockUpdatePanelVisibility).not.toHaveBeenCalled()

      // Collapsing the sidebar is layout-level, so it works from terminal focus
      fireEvent.keyDown(textarea, { key: 'b', ctrlKey: true })
      expect(mockUpdatePanelVisibility).toHaveBeenCalledTimes(1)
      expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', false)

      document.body.removeChild(terminalRoot)
    })

    it('opens the command palette when Ctrl+K is pressed from terminal focus', () => {
      renderWithRouter()

      const terminalRoot = document.createElement('div')
      terminalRoot.className = 'xterm'
      const textarea = document.createElement('textarea')
      terminalRoot.appendChild(textarea)
      document.body.appendChild(terminalRoot)
      textarea.focus()

      fireEvent.keyDown(textarea, { key: 'k', ctrlKey: true })

      expect(screen.getByPlaceholderText('Search commands, folders, settings...')).toBeInTheDocument()

      document.body.removeChild(terminalRoot)
    })

    it('opens command history when Ctrl+R is pressed from terminal focus', () => {
      renderWithRouter()

      const terminalRoot = document.createElement('div')
      terminalRoot.className = 'xterm'
      const textarea = document.createElement('textarea')
      terminalRoot.appendChild(textarea)
      document.body.appendChild(terminalRoot)
      textarea.focus()

      fireEvent.keyDown(textarea, { key: 'r', ctrlKey: true })

      expect(screen.getByText('Command History')).toBeInTheDocument()

      document.body.removeChild(terminalRoot)
    })
  })

  describe('Close flow persistence coordination', () => {
    it('waits for pending app-settings persistence before responding to close with no dirty files', async () => {
      let closeRequestedCallback: (() => Promise<boolean>) | undefined
      mockApi.window.onCloseRequested.mockImplementation((callback: () => Promise<boolean>) => {
        closeRequestedCallback = callback
        return vi.fn()
      })

      const folder = createFolder('a', '/workspace/a', 'blue')
      mockUseFolders.mockReturnValue([folder])
      mockUseActiveFolder.mockReturnValue(folder)
      mockUseActiveFolderId.mockReturnValue('a')

      const deferred = new Promise<void>((resolve) => {
        mockWaitForPendingAppSettingsPersistence.mockImplementationOnce(async () => {
          await new Promise<void>((r) => setTimeout(r, 0))
          resolve()
        })
      })

      renderWithRouter()
      expect(closeRequestedCallback).toBeDefined()
      if (!closeRequestedCallback) throw new Error('close callback missing')

      await expect(closeRequestedCallback()).resolves.toBe(false)

      expect(mockApi.window.respondToClose).not.toHaveBeenCalled()
      await deferred
      await waitFor(() => {
        expect(mockApi.window.respondToClose).toHaveBeenCalledWith('close')
      })
    })

    it('waits for pending app-settings persistence before confirm-dialog discard close', async () => {
      let closeRequestedCallback: (() => Promise<boolean>) | undefined
      mockApi.window.onCloseRequested.mockImplementation((callback: () => Promise<boolean>) => {
        closeRequestedCallback = callback
        return vi.fn()
      })

      const folder = createFolder('a', '/workspace/a', 'blue')
      mockUseFolders.mockReturnValue([folder])
      mockUseActiveFolder.mockReturnValue(folder)
      mockUseActiveFolderId.mockReturnValue('a')

      const dirtyEditorState = {
        activeFilePath: '/workspace/a/src/file.ts',
        openFiles: new Map([
          [
            '/workspace/a/src/file.ts',
            {
              filePath: '/workspace/a/src/file.ts',
              isDirty: true
            }
          ]
        ]),
        getDirtyFileCount: vi.fn(() => 1),
        saveAllDirty: vi.fn().mockResolvedValue(undefined),
        closeFile: vi.fn(),
        saveFile: vi.fn().mockResolvedValue(true)
      }

      const useEditorStoreModule = await import('@/stores/editor-store')
      const getStateSpy = vi.spyOn(useEditorStoreModule.useEditorStore, 'getState').mockReturnValue(
        dirtyEditorState as unknown as ReturnType<typeof useEditorStoreModule.useEditorStore.getState>
      )

      renderWithRouter()
      expect(closeRequestedCallback).toBeDefined()
      if (!closeRequestedCallback) throw new Error('close callback missing')

      await expect(closeRequestedCallback()).resolves.toBe(false)

      const dontSaveButton = await screen.findByRole('button', { name: "Don't Save" })

      let resolveWait: (() => void) | undefined
      mockWaitForPendingAppSettingsPersistence.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveWait = resolve
          })
      )

      await act(async () => {
        fireEvent.click(dontSaveButton)
      })

      expect(mockApi.window.respondToClose).not.toHaveBeenCalled()
      resolveWait?.()
      await waitFor(() => {
        expect(mockApi.window.respondToClose).toHaveBeenCalledWith('close')
      })

      getStateSpy.mockRestore()
    })

    it('still closes when waiting for app-settings persistence rejects', async () => {
      let closeRequestedCallback: (() => Promise<boolean>) | undefined
      mockApi.window.onCloseRequested.mockImplementation((callback: () => Promise<boolean>) => {
        closeRequestedCallback = callback
        return vi.fn()
      })

      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
      const folder = createFolder('a', '/workspace/a', 'blue')
      mockUseFolders.mockReturnValue([folder])
      mockUseActiveFolder.mockReturnValue(folder)
      mockUseActiveFolderId.mockReturnValue('a')

      mockWaitForPendingAppSettingsPersistence.mockRejectedValueOnce(new Error('settings flush failed'))

      renderWithRouter()
      expect(closeRequestedCallback).toBeDefined()
      if (!closeRequestedCallback) throw new Error('close callback missing')

      await expect(closeRequestedCallback()).resolves.toBe(false)

      await waitFor(() => {
        expect(mockApi.window.respondToClose).toHaveBeenCalledWith('close')
      })
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to wait for app settings persistence before close:',
        expect.any(Error)
      )

      consoleErrorSpy.mockRestore()
    })
  })

  describe('Folder switch watcher orchestration', () => {
    it('watches unrelated roots across folder switches and unwatches old root', async () => {
      const folders = [
        createFolder('a', '/workspace/a', 'blue'),
        createFolder('b', '/outside/b', 'green')
      ]

      mockUseFolders.mockReturnValue(folders)
      mockUseTerminals.mockReturnValue([])
      mockUseAllTerminals.mockReturnValue([])
      mockUseActiveTerminal.mockReturnValue(null)
      mockUseActiveTerminalId.mockReturnValue('')

      mockUseActiveFolder.mockReturnValue(folders[0])
      mockUseActiveFolderId.mockReturnValue('a')

      const view = renderWithRouter()

      await waitFor(() => {
        expect(mockApi.filesystem.watchDirectory).toHaveBeenCalledWith('/workspace/a')
      })

      mockUseActiveFolder.mockReturnValue(folders[1])
      mockUseActiveFolderId.mockReturnValue('b')
      view.rerender(
        <TooltipProvider>
          <MemoryRouter initialEntries={['/']}>
            <WorkspaceLayout />
          </MemoryRouter>
        </TooltipProvider>
      )

      await waitFor(() => {
        expect(mockApi.filesystem.watchDirectory).toHaveBeenCalledWith('/outside/b')
      })

      expect(mockApi.filesystem.unwatchDirectory).toHaveBeenCalledWith('/workspace/a')
    })

    it('ignores stale async watch completion from older folder switch', async () => {
      let resolveFirstWatch: (value: { success: boolean }) => void = () => undefined
      mockApi.filesystem.watchDirectory
        .mockImplementationOnce(
          () =>
            new Promise<{ success: boolean }>((resolve) => {
              resolveFirstWatch = resolve
            })
        )
        .mockResolvedValueOnce({ success: true })

      const folders = [
        createFolder('a', '/workspace/a', 'blue'),
        createFolder('c', '/workspace/c', 'purple')
      ]

      mockUseFolders.mockReturnValue(folders)
      mockUseTerminals.mockReturnValue([])
      mockUseAllTerminals.mockReturnValue([])
      mockUseActiveTerminal.mockReturnValue(null)
      mockUseActiveTerminalId.mockReturnValue('')

      mockUseActiveFolder.mockReturnValue(folders[0])
      mockUseActiveFolderId.mockReturnValue('a')
      const view = renderWithRouter()

      mockUseActiveFolder.mockReturnValue(folders[1])
      mockUseActiveFolderId.mockReturnValue('c')
      view.rerender(
        <TooltipProvider>
          <MemoryRouter initialEntries={['/']}>
            <WorkspaceLayout />
          </MemoryRouter>
        </TooltipProvider>
      )

      await waitFor(() => {
        expect(mockApi.filesystem.watchDirectory).toHaveBeenCalledWith('/workspace/c')
      })

      resolveFirstWatch({ success: true })

      await waitFor(() => {
        expect(mockApi.filesystem.unwatchDirectory).toHaveBeenCalledWith('/workspace/a')
      })
    })
  })
})
