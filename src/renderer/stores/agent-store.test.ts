import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  mockSendAgentPrompt,
  mockAbortAgentRun,
  mockResolveApproval,
  mockCloseAgentSession,
  listeners
} =
  vi.hoisted(() => ({
    mockSendAgentPrompt: vi.fn(() => Promise.resolve()),
    mockAbortAgentRun: vi.fn(() => Promise.resolve()),
      mockResolveApproval: vi.fn(() => Promise.resolve()),
    mockCloseAgentSession: vi.fn(() => Promise.resolve()),
    listeners: [] as ((name: string, payload: unknown) => void)[]
  }))

vi.mock('@/lib/agent-api', () => ({
  sendAgentPrompt: mockSendAgentPrompt,
  abortAgentRun: mockAbortAgentRun,
  resolveAgentApproval: mockResolveApproval,
  closeAgentSession: mockCloseAgentSession,
  onAgentEvent: (listener: (name: string, payload: unknown) => void) => {
    listeners.push(listener)
    return () => {}
  }
}))

const { useAgentStore } = await import('./agent-store')

const SESSION = 'session-1'
const ROOT = '/workspace/project'
const PROVIDER = 'anthropic'
const MODEL = 'claude-sonnet-4-6'

function emit(name: string, payload: Record<string, unknown>): void {
  for (const listener of listeners) listener(name, { sessionId: SESSION, ...payload })
}

function session() {
  return useAgentStore.getState().sessions.get(SESSION)
}

beforeEach(() => {
  vi.clearAllMocks()
  // Not cleared: the store subscribes to agent events once per process, as it
  // does in the app, so the listener registered by the first test is the one
  // every later test drives.
  useAgentStore.setState({ sessions: new Map(), persistRevision: 0 })
})

describe('agent-store', () => {
  it('shows the question and a pending answer before the model replies', async () => {
    await useAgentStore.getState().send(SESSION, 'what is here?', ROOT, PROVIDER, MODEL)

    expect(session()?.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(session()?.messages[0].text).toBe('what is here?')
    expect(session()?.messages[1].pending).toBe(true)
    expect(session()?.isRunning).toBe(true)
    expect(mockSendAgentPrompt).toHaveBeenCalledWith(SESSION, 'what is here?', ROOT, PROVIDER, MODEL, undefined)
  })

  it('appends deltas to the one streaming turn rather than adding messages', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)

    emit('chat.delta', { text: 'Hel' })
    emit('chat.delta', { text: 'lo' })

    expect(session()?.messages).toHaveLength(2)
    expect(session()?.messages[1].text).toBe('Hello')
  })

  it('ignores events addressed to another session', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)

    for (const listener of listeners) {
      listener('chat.delta', { sessionId: 'someone-else', text: 'nope' })
    }

    expect(session()?.messages[1].text).toBe('')
  })

  it('marks a tool finished in place instead of listing it twice', async () => {
    await useAgentStore.getState().send(SESSION, 'read it', ROOT, PROVIDER, MODEL)

    emit('chat.tool', { status: 'started', toolName: 'read_file' })
    emit('chat.tool', { status: 'finished', toolName: 'read_file' })

    expect(session()?.messages[1].toolCalls).toEqual([
      { toolName: 'read_file', status: 'finished' }
    ])
  })

  it('settles the turn when the run finishes', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)
    emit('chat.delta', { text: 'done' })

    emit('chat.done', { text: 'done', inputTokens: 10, outputTokens: 2 })

    expect(session()?.messages[1].pending).toBe(false)
    expect(session()?.isRunning).toBe(false)
  })

  it('falls back to the run text when no deltas arrived', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)

    emit('chat.done', { text: 'whole reply', inputTokens: 1, outputTokens: 1 })

    expect(session()?.messages[1].text).toBe('whole reply')
  })

  it('surfaces a failed run on the turn it belongs to', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)

    emit('chat.error', { message: 'ANTHROPIC_API_KEY is not set.' })

    expect(session()?.messages[1].error).toBe('ANTHROPIC_API_KEY is not set.')
    expect(session()?.messages[1].pending).toBe(false)
    expect(session()?.isRunning).toBe(false)
  })

  it('surfaces a send that never reached the sidecar', async () => {
    mockSendAgentPrompt.mockRejectedValueOnce(new Error('sidecar is not connected'))

    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)

    expect(session()?.messages[1].error).toBe('sidecar is not connected')
    expect(session()?.isRunning).toBe(false)
  })

  it('refuses a second prompt while a run is in flight', async () => {
    await useAgentStore.getState().send(SESSION, 'first', ROOT, PROVIDER, MODEL)
    await useAgentStore.getState().send(SESSION, 'second', ROOT, PROVIDER, MODEL)

    expect(mockSendAgentPrompt).toHaveBeenCalledTimes(1)
    expect(session()?.messages).toHaveLength(2)
  })

  it('ignores an empty prompt', async () => {
    await useAgentStore.getState().send(SESSION, '   ', ROOT, PROVIDER, MODEL)

    expect(mockSendAgentPrompt).not.toHaveBeenCalled()
    expect(session()).toBeUndefined()
  })

  it('stops the run when aborted', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)

    await useAgentStore.getState().abort(SESSION)

    expect(mockAbortAgentRun).toHaveBeenCalledWith(SESSION)
    expect(session()?.isRunning).toBe(false)
    expect(session()?.messages[1].pending).toBe(false)
  })

  it('surfaces a tool call that is waiting on the user', async () => {
    await useAgentStore.getState().send(SESSION, 'write a file', ROOT, PROVIDER, MODEL)

    emit('chat.approval', {
      toolCallId: 'call-1',
      toolName: 'write_file',
      input: { path: 'notes.md', content: 'hello' }
    })

    expect(session()?.approvals).toEqual([
      { toolCallId: 'call-1', toolName: 'write_file', input: { path: 'notes.md', content: 'hello' } }
    ])
  })

  it('reports the decision and clears the prompt', async () => {
    await useAgentStore.getState().send(SESSION, 'write a file', ROOT, PROVIDER, MODEL)
    emit('chat.approval', { toolCallId: 'call-1', toolName: 'write_file', input: {} })

    await useAgentStore.getState().approve(SESSION, 'call-1', true)

    expect(mockResolveApproval).toHaveBeenCalledWith(SESSION, 'call-1', true)
    expect(session()?.approvals).toEqual([])
  })

  it('carries a decline through as a decline', async () => {
    await useAgentStore.getState().send(SESSION, 'write a file', ROOT, PROVIDER, MODEL)
    emit('chat.approval', { toolCallId: 'call-1', toolName: 'write_file', input: {} })

    await useAgentStore.getState().approve(SESSION, 'call-1', false)

    expect(mockResolveApproval).toHaveBeenCalledWith(SESSION, 'call-1', false)
  })

  it('clears the prompt when the sidecar settles it on its own', async () => {
    await useAgentStore.getState().send(SESSION, 'write a file', ROOT, PROVIDER, MODEL)
    emit('chat.approval', { toolCallId: 'call-1', toolName: 'write_file', input: {} })

    // Fires on timeout and on abort, not just on a user decision
    emit('chat.approval.resolved', { toolCallId: 'call-1', approved: false })

    expect(session()?.approvals).toEqual([])
  })

  it('keeps several pending approvals distinct', async () => {
    await useAgentStore.getState().send(SESSION, 'write two files', ROOT, PROVIDER, MODEL)
    emit('chat.approval', { toolCallId: 'call-1', toolName: 'write_file', input: {} })
    emit('chat.approval', { toolCallId: 'call-2', toolName: 'write_file', input: {} })

    emit('chat.approval.resolved', { toolCallId: 'call-1', approved: true })

    expect(session()?.approvals.map((a) => a.toolCallId)).toEqual(['call-2'])
  })

  it('persists transcripts but never in-flight or approval state', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)
    emit('chat.approval', { toolCallId: 'call-1', toolName: 'write_file', input: {} })
    emit('chat.history', { messages: [{ id: 'a', role: 'user' }] })

    const snapshot = useAgentStore.getState().snapshot()

    expect(snapshot).toHaveLength(1)
    expect(snapshot[0].sessionId).toBe(SESSION)
    expect(snapshot[0].history).toEqual([{ id: 'a', role: 'user' }])
    // Restoring a pending approval would offer to approve a call nothing awaits
    expect(snapshot[0]).not.toHaveProperty('approvals')
    expect(snapshot[0]).not.toHaveProperty('isRunning')
  })

  it('leaves empty chats out of what is saved', async () => {
    await useAgentStore.getState().clear(SESSION)

    expect(useAgentStore.getState().snapshot()).toEqual([])
  })

  it('restores a conversation as idle with nothing pending', () => {
    useAgentStore.getState().hydrate([
      {
        sessionId: SESSION,
        messages: [
          { id: 'm1', role: 'user', text: 'earlier', toolCalls: [], pending: false }
        ],
        history: [{ id: 'a', role: 'user' }]
      }
    ])

    expect(session()?.messages[0].text).toBe('earlier')
    expect(session()?.isRunning).toBe(false)
    expect(session()?.approvals).toEqual([])
  })

  it('hands the restored history over on the first prompt only', async () => {
    useAgentStore.getState().hydrate([
      { sessionId: SESSION, messages: [], history: [{ id: 'a', role: 'user' }] }
    ])

    await useAgentStore.getState().send(SESSION, 'continue', ROOT, PROVIDER, MODEL)
    expect(mockSendAgentPrompt).toHaveBeenLastCalledWith(SESSION, 'continue', ROOT, PROVIDER, MODEL, [
      { id: 'a', role: 'user' }
    ])

    // The sidecar owns the live conversation from here on
    emit('chat.done', { text: 'ok', inputTokens: 1, outputTokens: 1 })
    await useAgentStore.getState().send(SESSION, 'again', ROOT, PROVIDER, MODEL)
    expect(mockSendAgentPrompt).toHaveBeenLastCalledWith(SESSION, 'again', ROOT, PROVIDER, MODEL, undefined)
  })

  it('sends no history for a conversation that never had one', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)

    expect(mockSendAgentPrompt).toHaveBeenCalledWith(SESSION, 'hi', ROOT, PROVIDER, MODEL, undefined)
  })

  it('marks the conversation dirty at run boundaries, not per token', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)
    const afterSend = useAgentStore.getState().persistRevision

    emit('chat.delta', { text: 'a' })
    emit('chat.delta', { text: 'b' })

    // Streaming must not re-queue a write per token
    expect(useAgentStore.getState().persistRevision).toBe(afterSend)

    emit('chat.done', { text: 'ab', inputTokens: 1, outputTokens: 1 })
    expect(useAgentStore.getState().persistRevision).toBeGreaterThan(afterSend)
  })

  it('re-sends the history after the session is released', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)
    emit('chat.history', { messages: [{ id: 'a', role: 'user' }] })
    emit('chat.done', { text: 'ok', inputTokens: 1, outputTokens: 1 })

    // Hiding the sidebar drops the sidecar's session but keeps the transcript
    await useAgentStore.getState().release(SESSION)

    expect(mockCloseAgentSession).toHaveBeenCalledWith(SESSION)
    expect(session()?.messages).toHaveLength(2)

    await useAgentStore.getState().send(SESSION, 'again', ROOT, PROVIDER, MODEL)

    // Otherwise the reopened chat shows messages the agent no longer remembers
    expect(mockSendAgentPrompt).toHaveBeenLastCalledWith(SESSION, 'again', ROOT, PROVIDER, MODEL, [
      { id: 'a', role: 'user' }
    ])
  })

  it('rebuilds the session when the model changed, keeping the conversation', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)
    emit('chat.history', { messages: [{ id: 'a', role: 'user' }] })
    emit('chat.done', { text: 'ok', inputTokens: 1, outputTokens: 1 })

    await useAgentStore.getState().send(SESSION, 'again', ROOT, PROVIDER, 'claude-opus-4-7')

    // The sidecar fixed the model when it built the session, so it has to go
    expect(mockCloseAgentSession).toHaveBeenCalledWith(SESSION)
    expect(mockSendAgentPrompt).toHaveBeenLastCalledWith(
      SESSION,
      'again',
      ROOT,
      PROVIDER,
      'claude-opus-4-7',
      [{ id: 'a', role: 'user' }]
    )
    expect(session()?.messages).toHaveLength(4)
  })

  it('rebuilds the session when the provider changed', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)
    emit('chat.done', { text: 'ok', inputTokens: 1, outputTokens: 1 })

    await useAgentStore.getState().send(SESSION, 'again', ROOT, 'gemini', MODEL)

    expect(mockCloseAgentSession).toHaveBeenCalledWith(SESSION)
  })

  it('keeps the session when neither provider nor model changed', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)
    emit('chat.done', { text: 'ok', inputTokens: 1, outputTokens: 1 })

    await useAgentStore.getState().send(SESSION, 'again', ROOT, PROVIDER, MODEL)

    // Rebuilding every prompt would throw away the agent's own context
    expect(mockCloseAgentSession).not.toHaveBeenCalled()
    expect(mockSendAgentPrompt).toHaveBeenLastCalledWith(
      SESSION,
      'again',
      ROOT,
      PROVIDER,
      MODEL,
      undefined
    )
  })

  it('does not ask for a restore when there was no conversation', async () => {
    await useAgentStore.getState().release(SESSION)
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)

    expect(mockSendAgentPrompt).toHaveBeenCalledWith(SESSION, 'hi', ROOT, PROVIDER, MODEL, undefined)
  })

  it('clears a pending approval when the session is released', async () => {
    await useAgentStore.getState().send(SESSION, 'write', ROOT, PROVIDER, MODEL)
    emit('chat.approval', { toolCallId: 'call-1', toolName: 'write_file', input: {} })

    await useAgentStore.getState().release(SESSION)

    // Nothing is waiting on that answer any more
    expect(session()?.approvals).toEqual([])
    expect(session()?.isRunning).toBe(false)
  })

  it('clearing a chat also drops the sidecar session behind it', async () => {
    await useAgentStore.getState().send(SESSION, 'hi', ROOT, PROVIDER, MODEL)
    emit('chat.history', { messages: [{ id: 'a', role: 'user' }] })

    await useAgentStore.getState().clear(SESSION)

    // Otherwise the agent answers the next prompt from the cleared conversation
    expect(mockCloseAgentSession).toHaveBeenCalledWith(SESSION)
    expect(session()?.messages).toEqual([])
    expect(session()?.history).toEqual([])
  })

  it('keeps transcripts separate per tab', async () => {
    await useAgentStore.getState().send(SESSION, 'first tab', ROOT, PROVIDER, MODEL)
    await useAgentStore.getState().send('session-2', 'second tab', ROOT, PROVIDER, MODEL)

    expect(useAgentStore.getState().sessions.get(SESSION)?.messages[0].text).toBe('first tab')
    expect(useAgentStore.getState().sessions.get('session-2')?.messages[0].text).toBe(
      'second tab'
    )
  })
})
