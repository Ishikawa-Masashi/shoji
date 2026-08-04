import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook } from '@testing-library/react'

const {
  mockTerminalSpawn,
  mockAddTerminal,
  mockSetTerminalPtyId,
  mockSetActiveTab,
  mockUpdatePanelVisibility,
  mockToastError
} = vi.hoisted(() => ({
  mockTerminalSpawn: vi.fn(),
  mockAddTerminal: vi.fn(),
  mockSetTerminalPtyId: vi.fn(),
  mockSetActiveTab: vi.fn(),
  mockUpdatePanelVisibility: vi.fn(),
  mockToastError: vi.fn()
}))

vi.mock('sonner', () => ({ toast: { error: mockToastError } }))

vi.mock('@/lib/api', () => ({
  terminalApi: { spawn: mockTerminalSpawn }
}))

const mockFolder = {
  id: 'folder-a',
  path: '/folders/a',
  defaultShell: 'zsh',
  envVars: undefined
}

vi.mock('@/stores/folder-store', () => ({
  useActiveFolder: () => mockFolder,
  useActiveFolderId: () => 'folder-a'
}))

const mockTerminalStoreState = {
  terminals: [] as Array<{ id: string; folderId: string }>
}

vi.mock('@/stores/terminal-store', () => ({
  useTerminalStore: { getState: () => mockTerminalStoreState },
  useTerminalActions: () => ({
    addTerminal: mockAddTerminal,
    setTerminalPtyId: mockSetTerminalPtyId
  })
}))

vi.mock('@/stores/terminal-panel-store', () => ({
  useTerminalPanelStore: (selector: (state: { setActiveTab: unknown }) => unknown) =>
    selector({ setActiveTab: mockSetActiveTab })
}))

const mockSettings = { defaultShell: 'bash', maxTerminalsPerFolder: 10 }

vi.mock('@/stores/app-settings-store', () => ({
  useDefaultShell: () => mockSettings.defaultShell,
  useMaxTerminalsPerFolder: () => mockSettings.maxTerminalsPerFolder
}))

vi.mock('@/hooks/use-app-settings', () => ({
  useUpdatePanelVisibility: () => mockUpdatePanelVisibility
}))

import { useCreatePanelTerminal } from './use-panel-terminal'

beforeEach(() => {
  vi.clearAllMocks()
  mockTerminalStoreState.terminals = []
  mockSettings.maxTerminalsPerFolder = 10
  mockTerminalSpawn.mockResolvedValue({ success: true, data: { id: 'pty-1' } })
  mockAddTerminal.mockReturnValue({ id: 'terminal-1' })
  mockUpdatePanelVisibility.mockResolvedValue(undefined)
})

describe('useCreatePanelTerminal', () => {
  it('spawns the terminal, selects it in the panel, and reveals the dock', async () => {
    const { result } = renderHook(() => useCreatePanelTerminal())

    await result.current()

    expect(mockTerminalSpawn).toHaveBeenCalledWith({ shell: 'zsh', cwd: '/folders/a' })
    expect(mockAddTerminal).toHaveBeenCalledWith('Terminal 1', 'folder-a', 'zsh', '/folders/a')
    expect(mockSetTerminalPtyId).toHaveBeenCalledWith('terminal-1', 'pty-1')
    expect(mockSetActiveTab).toHaveBeenCalledWith('folder-a', 'terminal-1')
    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('terminalPanelVisible', true)
  })

  it('uses the requested shell over the folder default', async () => {
    const { result } = renderHook(() => useCreatePanelTerminal())

    await result.current('/bin/fish')

    expect(mockTerminalSpawn).toHaveBeenCalledWith({
      shell: '/bin/fish',
      cwd: '/folders/a'
    })
  })

  it('refuses to exceed the per-folder terminal limit', async () => {
    mockSettings.maxTerminalsPerFolder = 1
    mockTerminalStoreState.terminals = [{ id: 'existing', folderId: 'folder-a' }]

    const { result } = renderHook(() => useCreatePanelTerminal())
    await result.current()

    expect(mockTerminalSpawn).not.toHaveBeenCalled()
    expect(mockToastError).toHaveBeenCalledWith('Maximum 1 terminals per folder')
  })

  it('does not add a store record when the spawn fails', async () => {
    mockTerminalSpawn.mockResolvedValue({ success: false, error: 'spawn failed' })

    const { result } = renderHook(() => useCreatePanelTerminal())
    await result.current()

    expect(mockAddTerminal).not.toHaveBeenCalled()
    expect(mockUpdatePanelVisibility).not.toHaveBeenCalled()
    expect(mockToastError).toHaveBeenCalledWith('spawn failed')
  })
})
