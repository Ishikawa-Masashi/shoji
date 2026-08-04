import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import type { PaneNode } from '@/types/workspace.types'
import { normalizeShellForStartup, useTerminalRestore } from './use-terminal-restore'

const {
  mockRecordTerminalContinuityEvent,
  mockBeginFolderContinuityCorrelation
} = vi.hoisted(() => ({
  mockRecordTerminalContinuityEvent: vi.fn(),
  mockBeginFolderContinuityCorrelation: vi.fn((folderId: string) => `corr-${folderId}`)
}))

const {
  mockLoadPersistedTerminals,
  mockSaveTerminalLayout,
  mockSetTerminalRestoreInProgress,
  mockTerminalSpawn,
  mockTerminalKill
} = vi.hoisted(() => ({
  mockLoadPersistedTerminals: vi.fn(),
  mockSaveTerminalLayout: vi.fn(),
  mockSetTerminalRestoreInProgress: vi.fn(),
  mockTerminalSpawn: vi.fn(),
  mockTerminalKill: vi.fn()
}))

vi.mock('./useTerminalAutoSave', () => ({
  loadPersistedTerminals: mockLoadPersistedTerminals,
  saveTerminalLayout: mockSaveTerminalLayout,
  setTerminalRestoreInProgress: mockSetTerminalRestoreInProgress
}))

vi.mock('@/lib/api', () => ({
  terminalApi: {
    spawn: mockTerminalSpawn,
    kill: mockTerminalKill
  }
}))

vi.mock('@/lib/shell-api', () => ({
  shellApi: {
    getAvailableShells: vi.fn().mockResolvedValue({ success: true, data: { available: [] } })
  }
}))

vi.mock('@/lib/terminal-continuity-instrumentation', () => ({
  beginFolderContinuityCorrelation: mockBeginFolderContinuityCorrelation,
  recordTerminalContinuityEvent: mockRecordTerminalContinuityEvent
}))

const mockFolderState = {
  activeFolderId: '',
  folders: [
    { id: 'folder-a', path: '/folders/a' },
    { id: 'folder-b', path: '/folders/b' }
  ]
}

vi.mock('../stores/folder-store', () => ({
  useFolderStore: Object.assign(
    (selector?: (state: typeof mockFolderState) => unknown) =>
      selector ? selector(mockFolderState) : mockFolderState,
    {
      getState: vi.fn(() => mockFolderState)
    }
  )
}))

const mockTerminalStoreState = {
  terminals: [] as Array<{ id: string; folderId: string; name: string; shell: string; ptyId?: string }>,
  activeTerminalId: '',
  selectTerminal: vi.fn(),
  setTerminals: vi.fn(),
  addTerminal: vi.fn(),
  setTerminalPtyId: vi.fn()
}

vi.mock('../stores/terminal-store', () => ({
  useTerminalStore: {
    getState: vi.fn(() => mockTerminalStoreState)
  }
}))

const mockWorkspaceStore = {
  getActivePaneLeaf: vi.fn(() => ({ id: 'pane-active', type: 'leaf', tabs: [], activeTabId: null })),
  setActiveTab: vi.fn(),
  root: {
    type: 'leaf',
    id: 'pane-active',
    tabs: [],
    activeTabId: null
  } as PaneNode
}

vi.mock('../stores/workspace-store', async () => {
  const actual = await vi.importActual('../stores/workspace-store')
  return {
    ...actual,
    useWorkspaceStore: {
      getState: vi.fn(() => mockWorkspaceStore)
    }
  }
})

vi.mock('../stores/app-settings-store', () => ({
  useAppSettingsStore: {
    getState: vi.fn(() => ({ settings: { defaultShell: 'bash' } }))
  }
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
  mockRecordTerminalContinuityEvent.mockReset()
  mockBeginFolderContinuityCorrelation.mockReset()
  mockBeginFolderContinuityCorrelation.mockImplementation((folderId: string) => `corr-${folderId}`)
  mockFolderState.activeFolderId = ''
  mockTerminalStoreState.terminals = []
  mockTerminalStoreState.activeTerminalId = ''
  mockWorkspaceStore.root = {
    type: 'leaf',
    id: 'pane-active',
    tabs: [],
    activeTabId: null
  } as PaneNode
  mockWorkspaceStore.getActivePaneLeaf.mockReturnValue({
    id: 'pane-active',
    type: 'leaf',
    tabs: [],
    activeTabId: null
  })
  mockLoadPersistedTerminals.mockResolvedValue(null)
  mockSaveTerminalLayout.mockResolvedValue(undefined)
  mockTerminalSpawn.mockResolvedValue({ success: true, data: { id: 'pty-1' } })
  mockTerminalKill.mockResolvedValue({ success: true, data: undefined })
  mockTerminalStoreState.addTerminal.mockImplementation(() => ({ id: 'new-terminal' }))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('normalizeShellForStartup', () => {
  it('returns powershell when shell is empty', () => {
    expect(normalizeShellForStartup('')).toBe('powershell')
    expect(normalizeShellForStartup(undefined)).toBe('powershell')
  })

  it('normalizes cmd to powershell in tauri windows context', () => {
    Object.defineProperty(window as unknown as Record<string, unknown>, '__TAURI_INTERNALS__', {
      value: {},
      configurable: true
    })

    Object.defineProperty(navigator, 'platform', {
      value: 'Win32',
      configurable: true
    })

    expect(normalizeShellForStartup('cmd')).toBe('powershell')
    expect(normalizeShellForStartup('CMD.EXE')).toBe('powershell')
    expect(normalizeShellForStartup(' powershell ')).toBe(' powershell ')

    Object.defineProperty(window as unknown as Record<string, unknown>, '__TAURI_INTERNALS__', {
      value: undefined,
      configurable: true
    })
  })

  it('does not normalize cmd outside tauri context', () => {
    Object.defineProperty(window as unknown as Record<string, unknown>, '__TAURI_INTERNALS__', {
      value: undefined,
      configurable: true
    })

    expect(normalizeShellForStartup('cmd')).toBe('cmd')
  })
})

describe('useTerminalRestore', () => {
  it('records folder-switch start and live-pty restore path selection', async () => {
    mockTerminalStoreState.terminals = [
      { id: 'a-live', folderId: 'folder-a', name: 'A', shell: 'bash', ptyId: 'pty-a' }
    ]
    mockLoadPersistedTerminals.mockResolvedValue({
      activeTerminalId: 'a-live',
      terminals: [
        {
          id: 'a-live',
          name: 'A',
          shell: 'bash',
          cwd: '/folders/a',
          scrollback: []
        }
      ],
      updatedAt: '2026-03-09T00:00:00.000Z'
    })

    renderHook(() => {
      mockFolderState.activeFolderId = 'folder-a'
      useTerminalRestore()
    })

    await waitFor(() => {
      expect(mockRecordTerminalContinuityEvent).toHaveBeenCalledWith({
        name: 'folder-switch-start',
        correlationId: 'corr-folder-a',
        folderId: 'folder-a',
        details: {
          previousFolderId: undefined,
          trigger: 'active-folder-changed',
          callId: expect.any(String),
          restoreOwnerId: expect.stringContaining('folder-a:')
        }
      })
    })

    expect(mockRecordTerminalContinuityEvent).toHaveBeenCalledWith({
      name: 'restore-path-selected',
      correlationId: 'corr-folder-a',
      folderId: 'folder-a',
      details: {
        path: 'live-pty',
        liveTerminalCount: 1
      }
    })
  })

  it('selects the persisted terminal without touching the pane tree', async () => {
    mockTerminalStoreState.terminals = [
      { id: 'a-live', folderId: 'folder-a', name: 'A', shell: 'bash', ptyId: 'pty-a' }
    ]
    mockLoadPersistedTerminals.mockResolvedValue({
      activeTerminalId: 'a-live',
      terminals: [
        {
          id: 'a-live',
          name: 'A',
          shell: 'bash',
          cwd: '/folders/a',
          scrollback: []
        }
      ],
      updatedAt: '2026-03-09T00:00:00.000Z'
    })

    renderHook(() => {
      mockFolderState.activeFolderId = 'folder-a'
      useTerminalRestore()
    })

    await waitFor(() => {
      expect(mockTerminalStoreState.selectTerminal).toHaveBeenCalledWith('a-live')
    })

    // Terminals live in the terminal panel — restoring must not add pane tabs
    expect(mockWorkspaceStore.setActiveTab).not.toHaveBeenCalled()
  })

  it('does not apply cancelled live-terminal restore state after a folder switch', async () => {
    const folderALayout = {
      resolve: undefined as ((value: null) => void) | undefined
    }

    mockTerminalStoreState.terminals = [
      { id: 'a-live', folderId: 'folder-a', name: 'A', shell: 'bash', ptyId: 'pty-a' },
      { id: 'b-live', folderId: 'folder-b', name: 'B', shell: 'bash', ptyId: 'pty-b' }
    ]

    mockLoadPersistedTerminals
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            folderALayout.resolve = resolve
          })
      )
      .mockResolvedValueOnce(null)

    const { rerender } = renderHook(({ folderId }) => {
      mockFolderState.activeFolderId = folderId
      useTerminalRestore()
    }, {
      initialProps: { folderId: 'folder-a' }
    })

    rerender({ folderId: 'folder-b' })

    await waitFor(() => {
      expect(mockTerminalStoreState.selectTerminal).toHaveBeenCalledWith('b-live')
    })

    folderALayout.resolve?.(null)

    await waitFor(() => {
      expect(mockLoadPersistedTerminals).toHaveBeenCalledTimes(2)
    })

    // The cancelled folder-a restore must not select its terminal
    expect(mockTerminalStoreState.selectTerminal).toHaveBeenCalledWith('b-live')
    expect(mockTerminalStoreState.selectTerminal).not.toHaveBeenCalledWith('a-live')
  })

  it('does not spawn a fallback terminal after cancelled restore errors', async () => {
    const folderALayout = {
      reject: undefined as ((reason?: unknown) => void) | undefined
    }
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    mockTerminalStoreState.terminals = [
      { id: 'b-live', folderId: 'folder-b', name: 'B', shell: 'bash', ptyId: 'pty-b' }
    ]

    mockLoadPersistedTerminals
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            folderALayout.reject = reject
          })
      )
      .mockResolvedValueOnce(null)

    try {
      const { rerender } = renderHook(({ folderId }) => {
        mockFolderState.activeFolderId = folderId
        useTerminalRestore()
      }, {
        initialProps: { folderId: 'folder-a' }
      })

      rerender({ folderId: 'folder-b' })

      await waitFor(() => {
        expect(mockTerminalStoreState.selectTerminal).toHaveBeenCalledWith('b-live')
        expect(mockTerminalStoreState.selectTerminal).toHaveBeenCalledWith('b-live')
      })

      folderALayout.reject?.(new Error('restore failed'))

      await waitFor(() => {
        expect(consoleErrorSpy).toHaveBeenCalledWith(
          'Failed to restore terminals:',
          expect.any(Error)
        )
      })

      await waitFor(() => {
        expect(mockTerminalSpawn).not.toHaveBeenCalled()
        expect(mockTerminalStoreState.addTerminal).not.toHaveBeenCalled()
      })
    } finally {
      consoleErrorSpy.mockRestore()
    }
  })

  it('kills a spawned pty when restore is cancelled after spawn succeeds', async () => {
    const spawnGate = {
      resolve: undefined as ((value: { success: true; data: { id: string } }) => void) | undefined
    }

    mockTerminalStoreState.terminals = [
      { id: 'b-live', folderId: 'folder-b', name: 'B', shell: 'bash', ptyId: 'pty-b' }
    ]

    mockLoadPersistedTerminals
      .mockImplementationOnce(
        () =>
          Promise.resolve({
            activeTerminalId: 'old-a',
            terminals: [
              {
                id: 'old-a',
                name: 'A',
                shell: 'bash',
                cwd: '/folders/a',
                scrollback: []
              }
            ],
            updatedAt: '2026-03-09T00:00:00.000Z'
          })
      )
      .mockResolvedValueOnce(null)

    mockTerminalSpawn.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          spawnGate.resolve = resolve as (value: { success: true; data: { id: string } }) => void
        })
    )

    const { rerender } = renderHook(({ folderId }) => {
      mockFolderState.activeFolderId = folderId
      useTerminalRestore()
    }, {
      initialProps: { folderId: 'folder-a' }
    })

    await waitFor(() => {
      expect(mockTerminalSpawn).toHaveBeenCalledTimes(1)
    })

    rerender({ folderId: 'folder-b' })
    mockTerminalStoreState.terminals = [
      { id: 'b-live', folderId: 'folder-b', name: 'B', shell: 'bash', ptyId: 'pty-b' }
    ]

    await waitFor(() => {
      expect(mockTerminalStoreState.selectTerminal).toHaveBeenCalledWith('b-live')
    })

    spawnGate.resolve?.({ success: true, data: { id: 'pty-orphan' } })

    await waitFor(() => {
      expect(mockTerminalKill).toHaveBeenCalledWith('pty-orphan')
    })

    expect(mockTerminalStoreState.setTerminals).not.toHaveBeenCalled()
    expect(mockTerminalStoreState.selectTerminal).not.toHaveBeenCalledWith('new-terminal')
  })

  it('records persisted replay restore path when loading from disk', async () => {
    mockTerminalStoreState.terminals = []
    mockLoadPersistedTerminals.mockResolvedValue({
      activeTerminalId: 'persisted-a',
      terminals: [
        {
          id: 'persisted-a',
          name: 'A',
          shell: 'bash',
          cwd: '/folders/a',
          scrollback: ['line 1']
        }
      ],
      updatedAt: '2026-03-09T00:00:00.000Z'
    })

    renderHook(() => {
      mockFolderState.activeFolderId = 'folder-a'
      useTerminalRestore()
    })

    await waitFor(() => {
      expect(mockRecordTerminalContinuityEvent).toHaveBeenCalledWith({
        name: 'restore-path-selected',
        correlationId: 'corr-folder-a',
        folderId: 'folder-a',
        details: {
          path: 'persisted-replay',
          persistedTerminalCount: 1
        }
      })
    })

    await waitFor(() => {
      expect(mockRecordTerminalContinuityEvent).toHaveBeenCalledWith({
        name: 'restore-complete',
        correlationId: 'corr-folder-a',
        folderId: 'folder-a',
        terminalId: expect.any(String),
        details: {
          path: 'persisted-replay',
          persistedTerminalCount: 1,
          restoredTerminalCount: 1,
          attempt: 0
        }
      })
    })
  })

  it('does not emit restore-complete after a cancelled persisted replay', async () => {
    const spawnGate = {
      resolve: undefined as ((value: { success: true; data: { id: string } }) => void) | undefined
    }

    mockTerminalStoreState.terminals = []
    mockLoadPersistedTerminals
      .mockResolvedValueOnce({
        activeTerminalId: 'persisted-a',
        terminals: [
          {
            id: 'persisted-a',
            name: 'A',
            shell: 'bash',
            cwd: '/folders/a',
            scrollback: ['line 1']
          }
        ],
        updatedAt: '2026-03-09T00:00:00.000Z'
      })
      .mockResolvedValueOnce(null)
    mockTerminalSpawn.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          spawnGate.resolve = resolve as (value: { success: true; data: { id: string } }) => void
        })
    )

    const { rerender } = renderHook(({ folderId }) => {
      mockFolderState.activeFolderId = folderId
      useTerminalRestore()
    }, {
      initialProps: { folderId: 'folder-a' }
    })

    await waitFor(() => {
      expect(mockTerminalSpawn).toHaveBeenCalledTimes(1)
    })

    rerender({ folderId: 'folder-b' })
    mockTerminalStoreState.terminals = [
      { id: 'b-live', folderId: 'folder-b', name: 'B', shell: 'bash', ptyId: 'pty-b' }
    ]

    await waitFor(() => {
      expect(mockTerminalStoreState.selectTerminal).toHaveBeenCalledWith('b-live')
    })

    spawnGate.resolve?.({ success: true, data: { id: 'pty-orphan' } })

    await waitFor(() => {
      expect(mockTerminalKill).toHaveBeenCalledWith('pty-orphan')
    })

    expect(mockRecordTerminalContinuityEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'restore-complete',
        correlationId: 'corr-folder-a'
      })
    )
  })

  it('passes a stable owner token when marking restore progress', async () => {
    mockTerminalStoreState.terminals = [
      { id: 'a-live', folderId: 'folder-a', name: 'A', shell: 'bash', ptyId: 'pty-a' }
    ]
    mockLoadPersistedTerminals.mockResolvedValue(null)

    const { unmount } = renderHook(() => {
      mockFolderState.activeFolderId = 'folder-a'
      useTerminalRestore()
    })

    await waitFor(() => {
      expect(mockSetTerminalRestoreInProgress).toHaveBeenCalledWith(
        'folder-a',
        true,
        expect.any(String)
      )
    })

    const ownerToken = mockSetTerminalRestoreInProgress.mock.calls[0][2]
    unmount()

    await waitFor(() => {
      expect(mockSetTerminalRestoreInProgress).toHaveBeenCalledWith('folder-a', false, ownerToken)
    })
  })

  it('kills a spawned default terminal pty when restore is cancelled after spawn succeeds', async () => {
    const spawnGate = {
      resolve: undefined as ((value: { success: true; data: { id: string } }) => void) | undefined
    }

    mockTerminalStoreState.terminals = []
    mockTerminalStoreState.addTerminal.mockImplementation(() => ({ id: 'new-terminal' }))
    mockLoadPersistedTerminals
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
    mockTerminalSpawn.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          spawnGate.resolve = resolve as (value: { success: true; data: { id: string } }) => void
        })
    )

    const { rerender } = renderHook(({ folderId }) => {
      mockFolderState.activeFolderId = folderId
      useTerminalRestore()
    }, {
      initialProps: { folderId: 'folder-a' }
    })

    await waitFor(() => {
      expect(mockTerminalSpawn).toHaveBeenCalledTimes(1)
    })

    mockTerminalStoreState.terminals = [
      { id: 'b-live', folderId: 'folder-b', name: 'B', shell: 'bash', ptyId: 'pty-b' }
    ]
    rerender({ folderId: 'folder-b' })

    await waitFor(() => {
      expect(mockTerminalStoreState.selectTerminal).toHaveBeenCalledWith('b-live')
    })

    spawnGate.resolve?.({ success: true, data: { id: 'pty-default-orphan' } })

    await waitFor(() => {
      expect(mockTerminalKill).toHaveBeenCalledWith('pty-default-orphan')
    })

    expect(mockTerminalStoreState.addTerminal).not.toHaveBeenCalled()
    expect(mockTerminalStoreState.setTerminalPtyId).not.toHaveBeenCalled()
    expect(mockTerminalStoreState.selectTerminal).not.toHaveBeenCalledWith('new-terminal')
  })

  // Folder Switch Terminal Preservation tests
  // These tests verify the behavioral contract that PTYs are NOT killed when switching folders
  it('should NOT call terminalApi.kill when switching folders with live terminals', async () => {
    // Setup: terminals exist in both folders with live PTYs
    mockTerminalStoreState.terminals = [
      { id: 'a-live', folderId: 'folder-a', name: 'A', shell: 'bash', ptyId: 'pty-a' },
      { id: 'b-live', folderId: 'folder-b', name: 'B', shell: 'bash', ptyId: 'pty-b' }
    ]
    mockLoadPersistedTerminals.mockResolvedValue(null)

    const { rerender } = renderHook(({ folderId }) => {
      mockFolderState.activeFolderId = folderId
      useTerminalRestore()
    }, {
      initialProps: { folderId: 'folder-a' }
    })

    // Switch to folder-b
    rerender({ folderId: 'folder-b' })

    await waitFor(() => {
      expect(mockSaveTerminalLayout).toHaveBeenCalledWith(
        'folder-a',
        expect.objectContaining({
          correlationId: 'corr-folder-b',
          reason: 'folder-switch',
          targetFolderId: 'folder-b'
        })
      )
    })

    // The key assertion: terminalApi.kill should NOT be called during folder switch
    // (the old implementation would have called kill for folder-a's terminals)
    expect(mockTerminalKill).not.toHaveBeenCalled()
  })
})