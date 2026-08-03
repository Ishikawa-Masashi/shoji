import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAgentSidecarClient } from './agent-sidecar-client'

/**
 * jsdom has no WebSocket server, so this stands in for the sidecar: tests drive
 * it to deliver responses and events the way the real socket would.
 */
class FakeWebSocket {
  static instances: FakeWebSocket[] = []
  static readonly OPEN = 1

  readyState = 0
  sent: string[] = []
  private listeners = new Map<string, ((event: unknown) => void)[]>()

  constructor(public url: string) {
    FakeWebSocket.instances.push(this)
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const existing = this.listeners.get(type) ?? []
    this.listeners.set(type, [...existing, listener])
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.readyState = 3
    this.emit('close', {})
  }

  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN
    this.emit('open', {})
  }

  deliver(message: unknown): void {
    this.emit('message', { data: JSON.stringify(message) })
  }

  /** The id the client assigned to its nth outgoing command. */
  sentId(index = 0): string {
    return (JSON.parse(this.sent[index]) as { id: string }).id
  }
}

const info = { port: 1234, token: 'secret token' }

beforeEach(() => {
  FakeWebSocket.instances = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function connectedClient() {
  const client = createAgentSidecarClient()
  const connecting = client.connect(info)
  FakeWebSocket.instances[0].open()
  await connecting
  return { client, socket: FakeWebSocket.instances[0] }
}

describe('agent-sidecar-client', () => {
  it('presents the token on the handshake, url-encoded', async () => {
    const { socket } = await connectedClient()

    expect(socket.url).toBe('ws://127.0.0.1:1234?token=secret%20token')
  })

  it('resolves a request with the matching response', async () => {
    const { client, socket } = await connectedClient()

    const health = client.request<{ sdkVersion: string }>('health')
    socket.deliver({
      type: 'response',
      id: socket.sentId(),
      ok: true,
      result: { sdkVersion: '0.0.69' }
    })

    await expect(health).resolves.toEqual({ sdkVersion: '0.0.69' })
  })

  it('correlates responses by id rather than arrival order', async () => {
    const { client, socket } = await connectedClient()

    const first = client.request<string>('a')
    const second = client.request<string>('b')
    // Answer out of order, as a real agent doing concurrent work would
    socket.deliver({ type: 'response', id: socket.sentId(1), ok: true, result: 'second' })
    socket.deliver({ type: 'response', id: socket.sentId(0), ok: true, result: 'first' })

    await expect(first).resolves.toBe('first')
    await expect(second).resolves.toBe('second')
  })

  it('rejects a request the sidecar reports as failed', async () => {
    const { client, socket } = await connectedClient()

    const request = client.request('nope')
    socket.deliver({
      type: 'response',
      id: socket.sentId(),
      ok: false,
      error: 'unknown command: nope'
    })

    await expect(request).rejects.toThrow('unknown command: nope')
  })

  it('delivers events to subscribers without a request', async () => {
    const { client, socket } = await connectedClient()
    const listener = vi.fn()
    client.onEvent(listener)

    socket.deliver({ type: 'event', event: { name: 'chat_text', payload: { text: 'hi' } } })

    expect(listener).toHaveBeenCalledWith('chat_text', { text: 'hi' })
  })

  it('stops delivering to a listener once it unsubscribes', async () => {
    const { client, socket } = await connectedClient()
    const listener = vi.fn()
    client.onEvent(listener)()

    socket.deliver({ type: 'event', event: { name: 'chat_text', payload: null } })

    expect(listener).not.toHaveBeenCalled()
  })

  it('fails in-flight requests when the connection drops', async () => {
    const { client, socket } = await connectedClient()

    const request = client.request('health')
    socket.close()

    // Otherwise a crashed sidecar leaves callers waiting for the full timeout
    await expect(request).rejects.toThrow('connection closed')
    expect(client.isConnected).toBe(false)
  })

  it('refuses to send before the socket is open', async () => {
    const client = createAgentSidecarClient()

    await expect(client.request('health')).rejects.toThrow('not connected')
  })

  it('ignores malformed frames instead of throwing', async () => {
    const { client, socket } = await connectedClient()
    const listener = vi.fn()
    client.onEvent(listener)

    socket.emit('message', { data: 'not json' })

    expect(listener).not.toHaveBeenCalled()
  })
})
