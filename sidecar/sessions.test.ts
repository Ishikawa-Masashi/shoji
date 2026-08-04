import { describe, expect, it, vi } from 'vitest'
import { createSessionRegistry } from './sessions'
import type { ChatSession } from './chat'

const ROOT = '/workspace/project'

function fakeSession(
  sessionId: string,
  workspaceRoot: string,
  provider: string,
  model: string,
  history?: unknown[]
): ChatSession {
  return {
    provider,
    model,
    workspaceRoot,
    send: vi.fn(() => Promise.resolve()),
    abort: vi.fn(),
    resolveApproval: vi.fn(),
    // Stands in for the runtime's transcript: what it was seeded with, plus a
    // turn of its own, so an inherited history is visible in the next session.
    snapshotHistory: () => [...(history ?? []), `turn:${sessionId}:${model}`]
  }
}

function registry() {
  const create = vi.fn(fakeSession)
  return { create, sessions: createSessionRegistry(create) }
}

const request = { sessionId: 'chat-1', provider: 'anthropic', model: 'claude-sonnet-4-6', workspaceRoot: ROOT }

describe('createSessionRegistry', () => {
  it('reuses the session while provider and model are unchanged', () => {
    const { create, sessions } = registry()

    const first = sessions.resolve(request)
    const second = sessions.resolve(request)

    // Rebuilding every prompt would throw away the runtime's own context
    expect(second).toBe(first)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('rebuilds with the new model, carrying the transcript over', () => {
    const { create, sessions } = registry()
    const first = sessions.resolve(request)

    const second = sessions.resolve({ ...request, model: 'claude-opus-4-7' })

    expect(second).not.toBe(first)
    expect(second.model).toBe('claude-opus-4-7')
    expect(first.abort).toHaveBeenCalled()
    // Otherwise switching model would silently restart the conversation
    expect(create).toHaveBeenLastCalledWith('chat-1', ROOT, 'anthropic', 'claude-opus-4-7', [
      'turn:chat-1:claude-sonnet-4-6'
    ])
  })

  it('rebuilds when the provider changed', () => {
    const { sessions } = registry()
    const first = sessions.resolve(request)

    const second = sessions.resolve({ ...request, provider: 'gemini', model: 'gemini-flash-latest' })

    expect(second).not.toBe(first)
    expect(second.provider).toBe('gemini')
  })

  it('keeps the original workspace when rebuilding', () => {
    const { create, sessions } = registry()
    sessions.resolve(request)

    // A prompt naming another root must not widen where the tools may reach
    sessions.resolve({ ...request, model: 'claude-opus-4-7', workspaceRoot: '/elsewhere' })

    expect(create).toHaveBeenLastCalledWith(
      'chat-1',
      ROOT,
      'anthropic',
      'claude-opus-4-7',
      expect.anything()
    )
  })

  it('seeds a restored session with the history it was given', () => {
    const { create, sessions } = registry()

    sessions.resolve({ ...request, history: ['saved'] })

    expect(create).toHaveBeenCalledWith('chat-1', ROOT, 'anthropic', 'claude-sonnet-4-6', ['saved'])
  })

  it('aborts and forgets a closed session', () => {
    const { create, sessions } = registry()
    const first = sessions.resolve(request)

    sessions.close('chat-1')

    expect(first.abort).toHaveBeenCalled()
    expect(sessions.get('chat-1')).toBeUndefined()
    // Nothing is left to inherit from, so the next prompt starts fresh
    sessions.resolve(request)
    expect(create).toHaveBeenLastCalledWith('chat-1', ROOT, 'anthropic', 'claude-sonnet-4-6', undefined)
  })

  it('ignores closing a session that was never opened', () => {
    const { sessions } = registry()

    expect(() => sessions.close('chat-9')).not.toThrow()
  })
})
