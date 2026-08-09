import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useAppSettingsStore } from '@/stores/app-settings-store'
import { useFolderStore } from '@/stores/folder-store'
import { focusFirstTarget } from '@/lib/focus-navigation'

const { mockGetCredentialStatus, mockSetApiKey } = vi.hoisted(() => ({
  mockGetCredentialStatus: vi.fn(() =>
    Promise.resolve({ success: true, data: { provider: 'anthropic', hasApiKey: false } })
  ),
  mockSetApiKey: vi.fn(() => Promise.resolve({ success: true }))
}))

vi.mock('@/lib/agent-api', () => ({
  agentApi: {
    getCredentialStatus: mockGetCredentialStatus,
    setApiKey: mockSetApiKey,
    deleteApiKey: vi.fn(() => Promise.resolve({ success: true }))
  },
  sendAgentPrompt: vi.fn(() => Promise.resolve()),
  abortAgentRun: vi.fn(() => Promise.resolve()),
  resolveAgentApproval: vi.fn(() => Promise.resolve()),
  closeAgentSession: vi.fn(() => Promise.resolve()),
  onAgentEvent: () => () => {}
}))

vi.mock('@/hooks/use-app-settings', () => ({
  useUpdateAppSetting: () => mockUpdateSetting
}))

const mockUpdateSetting = vi.fn(() => Promise.resolve())

const { AgentPanel } = await import('./AgentPanel')

beforeEach(() => {
  vi.clearAllMocks()
  useFolderStore.setState({
    folders: [{ id: 'f1', name: 'Home', color: 'blue', path: '/home/me' }],
    activeFolderId: 'f1'
  })
  useAppSettingsStore.setState((state) => ({
    settings: {
      ...state.settings,
      agentProvider: 'anthropic',
      agentModel: 'claude-sonnet-4-6'
    }
  }))
})

describe('AgentPanel settings', () => {
  it('shows which provider and model will answer', () => {
    render(<AgentPanel sessionId="s1" isVisible />)

    expect(screen.getByRole('button', { name: /Anthropic · claude-sonnet-4-6/ })).toBeInTheDocument()
  })

  it('opens the agent settings without leaving the panel', async () => {
    render(<AgentPanel sessionId="s1" isVisible />)

    // Closed until asked for: the transcript is what the panel is for
    expect(screen.queryByLabelText('Provider')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Anthropic ·/ }))

    expect(await screen.findByLabelText('Provider')).toBeInTheDocument()
    expect(screen.getByLabelText(/API key/)).toBeInTheDocument()
    expect(screen.getByLabelText('Model')).toBeInTheDocument()
  })

  it('closes again on a second click', async () => {
    render(<AgentPanel sessionId="s1" isVisible />)
    const toggle = screen.getByRole('button', { name: /Anthropic ·/ })

    fireEvent.click(toggle)
    await screen.findByLabelText('Provider')
    fireEvent.click(toggle)

    await waitFor(() => expect(screen.queryByLabelText('Provider')).not.toBeInTheDocument())
  })

  it('reports the key it holds for the chosen provider', async () => {
    mockGetCredentialStatus.mockResolvedValue({
      success: true,
      data: { provider: 'anthropic', hasApiKey: true }
    })
    render(<AgentPanel sessionId="s1" isVisible />)

    fireEvent.click(screen.getByRole('button', { name: /Anthropic ·/ }))

    expect(await screen.findByText(/A key is stored/)).toBeInTheDocument()
    expect(mockGetCredentialStatus).toHaveBeenCalledWith('anthropic')
  })
})

describe('AgentPanel focus region marker', () => {
  it('marks the message input as the region focus target, for the right-sidebar region to land on', () => {
    const { container } = render(<AgentPanel sessionId="s1" isVisible />)
    const input = screen.getByLabelText('Message the agent')

    // The panel auto-focuses this input on mount (isVisible), which would make
    // the assertion below pass even with the [data-focus-target] marker
    // deleted. Blurring first isolates what focusFirstTarget itself does.
    input.blur()
    expect(document.activeElement).not.toBe(input)

    const root = container.firstElementChild as HTMLElement
    expect(focusFirstTarget(root)).toBe(true)
    expect(document.activeElement).toBe(input)
  })
})
