import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockGetSidecarInfo, mockPushCredentials, mockClient } = vi.hoisted(() => ({
  mockGetSidecarInfo: vi.fn(),
  mockPushCredentials: vi.fn(() => Promise.resolve({ success: true, data: undefined })),
  mockClient: {
    connect: vi.fn(() => Promise.resolve()),
    request: vi.fn(),
    onEvent: vi.fn(() => () => {}),
    close: vi.fn(),
    isConnected: false
  }
}))

vi.mock('./tauri-agent-api', () => ({
  createTauriAgentApi: () => ({
    getSidecarInfo: mockGetSidecarInfo,
    pushCredentials: mockPushCredentials
  })
}))

vi.mock('./agent-sidecar-client', () => ({
  createAgentSidecarClient: () => mockClient
}))

const { connectAgent, getAgentHealth } = await import('./agent-api')

const info = { port: 4321, token: 'tok' }

beforeEach(() => {
  vi.clearAllMocks()
  mockClient.isConnected = false
  mockGetSidecarInfo.mockResolvedValue({ success: true, data: info })
})

describe('agent-api', () => {
  it('starts the sidecar and connects with what Rust reported', async () => {
    await connectAgent()

    expect(mockGetSidecarInfo).toHaveBeenCalledTimes(1)
    expect(mockClient.connect).toHaveBeenCalledWith(info)
  })

  it('hands the stored keys over before anyone can send', async () => {
    await connectAgent()

    // Otherwise the first prompt races the credentials and fails as unkeyed
    expect(mockPushCredentials).toHaveBeenCalledWith(
      expect.arrayContaining(['anthropic'])
    )
  })

  it('does not restart the sidecar once connected', async () => {
    mockClient.isConnected = true

    await connectAgent()

    expect(mockGetSidecarInfo).not.toHaveBeenCalled()
    expect(mockClient.connect).not.toHaveBeenCalled()
  })

  it('surfaces the reason the sidecar could not start', async () => {
    mockGetSidecarInfo.mockResolvedValue({
      success: false,
      error: 'bun not found',
      code: 'SIDECAR_START_FAILED'
    })

    await expect(connectAgent()).rejects.toThrow('bun not found')
    expect(mockClient.connect).not.toHaveBeenCalled()
  })

  it('connects before asking for health, so callers need not sequence it', async () => {
    mockClient.request.mockResolvedValue({ sdkVersion: '0.0.69', pid: 1, workspaceRoot: '/w' })

    const health = await getAgentHealth()

    expect(mockClient.connect).toHaveBeenCalled()
    expect(mockClient.request).toHaveBeenCalledWith('health')
    expect(health.sdkVersion).toBe('0.0.69')
  })
})
