import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSendAgentPrompt, mockAbortAgentRun, listeners } = vi.hoisted(() => ({
  mockSendAgentPrompt: vi.fn(() => Promise.resolve()),
  mockAbortAgentRun: vi.fn(() => Promise.resolve()),
  listeners: [] as ((name: string, payload: unknown) => void)[]
}))

vi.mock('@/lib/agent-api', () => ({
  sendAgentPrompt: mockSendAgentPrompt,
  abortAgentRun: mockAbortAgentRun,
  onAgentEvent: (listener: (name: string, payload: unknown) => void) => {
    listeners.push(listener)
    return () => {}
  }
}))

const { useAgentStore } = await import('./agent-store')

const SESSION = 'session-1'

function emit(name: string, payload: Record<string, unknown>): void {
  for (const listener of listeners) listener(name, { sessionId: SESSION, ...payload })
}

function session() {
  return useAgentStore.getState().sessions.get(SESSION)
}

beforeEach(() => {
  vi.clearAllMocks()
  listeners.length = 0
  useAgentStore.setState({ sessions: new Map(), isSubscribed: false })
})

describe('agent-store', () => {
  it('shows the question and a pending answer before the model replies', async () => {
    await useAgentStore.getState().send(SESSION, 'what is here?')

    expect(session()?.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(session()?.messages[0].text).toBe('what is here?')
    expect(session()?.messages[1].pending).toBe(true)
    expect(session()?.isRunning).toBe(true)
    expect(mockSendAgentPrompt).toHaveBeenCalledWith(SESSION, 'what is here?')
  })

  it('appends deltas to the one streaming turn rather than adding messages', async () => {
    await useAgentStore.getState().send(SESSION, 'hi')

    emit('chat.delta', { text: 'Hel' })
    emit('chat.delta', { text: 'lo' })

    expect(session()?.messages).toHaveLength(2)
    expect(session()?.messages[1].text).toBe('Hello')
  })

  it('ignores events addressed to another session', async () => {
    await useAgentStore.getState().send(SESSION, 'hi')

    for (const listener of listeners) {
      listener('chat.delta', { sessionId: 'someone-else', text: 'nope' })
    }

    expect(session()?.messages[1].text).toBe('')
  })

  it('marks a tool finished in place instead of listing it twice', async () => {
    await useAgentStore.getState().send(SESSION, 'read it')

    emit('chat.tool', { status: 'started', toolName: 'read_file' })
    emit('chat.tool', { status: 'finished', toolName: 'read_file' })

    expect(session()?.messages[1].toolCalls).toEqual([
      { toolName: 'read_file', status: 'finished' }
    ])
  })

  it('settles the turn when the run finishes', async () => {
    await useAgentStore.getState().send(SESSION, 'hi')
    emit('chat.delta', { text: 'done' })

    emit('chat.done', { text: 'done', inputTokens: 10, outputTokens: 2 })

    expect(session()?.messages[1].pending).toBe(false)
    expect(session()?.isRunning).toBe(false)
  })

  it('falls back to the run text when no deltas arrived', async () => {
    await useAgentStore.getState().send(SESSION, 'hi')

    emit('chat.done', { text: 'whole reply', inputTokens: 1, outputTokens: 1 })

    expect(session()?.messages[1].text).toBe('whole reply')
  })

  it('surfaces a failed run on the turn it belongs to', async () => {
    await useAgentStore.getState().send(SESSION, 'hi')

    emit('chat.error', { message: 'ANTHROPIC_API_KEY is not set.' })

    expect(session()?.messages[1].error).toBe('ANTHROPIC_API_KEY is not set.')
    expect(session()?.messages[1].pending).toBe(false)
    expect(session()?.isRunning).toBe(false)
  })

  it('surfaces a send that never reached the sidecar', async () => {
    mockSendAgentPrompt.mockRejectedValueOnce(new Error('sidecar is not connected'))

    await useAgentStore.getState().send(SESSION, 'hi')

    expect(session()?.messages[1].error).toBe('sidecar is not connected')
    expect(session()?.isRunning).toBe(false)
  })

  it('refuses a second prompt while a run is in flight', async () => {
    await useAgentStore.getState().send(SESSION, 'first')
    await useAgentStore.getState().send(SESSION, 'second')

    expect(mockSendAgentPrompt).toHaveBeenCalledTimes(1)
    expect(session()?.messages).toHaveLength(2)
  })

  it('ignores an empty prompt', async () => {
    await useAgentStore.getState().send(SESSION, '   ')

    expect(mockSendAgentPrompt).not.toHaveBeenCalled()
    expect(session()).toBeUndefined()
  })

  it('stops the run when aborted', async () => {
    await useAgentStore.getState().send(SESSION, 'hi')

    await useAgentStore.getState().abort(SESSION)

    expect(mockAbortAgentRun).toHaveBeenCalledWith(SESSION)
    expect(session()?.isRunning).toBe(false)
    expect(session()?.messages[1].pending).toBe(false)
  })

  it('keeps transcripts separate per tab', async () => {
    await useAgentStore.getState().send(SESSION, 'first tab')
    await useAgentStore.getState().send('session-2', 'second tab')

    expect(useAgentStore.getState().sessions.get(SESSION)?.messages[0].text).toBe('first tab')
    expect(useAgentStore.getState().sessions.get('session-2')?.messages[0].text).toBe(
      'second tab'
    )
  })
})
