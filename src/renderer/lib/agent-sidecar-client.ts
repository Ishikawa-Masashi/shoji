import type { AgentSidecarInfo } from '@shared/types/agent.types'

/**
 * WebSocket client for the agent sidecar.
 *
 * Requests are correlated by id; events arrive unsolicited. The sidecar hosts
 * the Cline SDK, which needs a Node runtime, so this socket — not Tauri IPC —
 * is how the renderer talks to it. The app's CSP already allows
 * `ws://localhost:*`.
 */

interface SidecarResponse {
  type: 'response'
  id: string
  ok: boolean
  result?: unknown
  error?: string
}

interface SidecarEvent {
  type: 'event'
  event: { name: string; payload: unknown }
}

type SidecarMessage = SidecarResponse | SidecarEvent

export type AgentEventListener = (name: string, payload: unknown) => void

/** How long a command waits before giving up on the sidecar. */
const REQUEST_TIMEOUT_MS = 30_000

export interface AgentSidecarClient {
  connect: (info: AgentSidecarInfo) => Promise<void>
  request: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
  onEvent: (listener: AgentEventListener) => () => void
  close: () => void
  readonly isConnected: boolean
}

export function createAgentSidecarClient(): AgentSidecarClient {
  let socket: WebSocket | null = null
  let nextRequestId = 0
  const pending = new Map<
    string,
    { resolve: (value: never) => void; reject: (reason: Error) => void; timer: number }
  >()
  const listeners = new Set<AgentEventListener>()

  function settleAllPending(reason: Error): void {
    for (const [, entry] of pending) {
      window.clearTimeout(entry.timer)
      entry.reject(reason)
    }
    pending.clear()
  }

  function handleMessage(raw: string): void {
    let message: SidecarMessage
    try {
      message = JSON.parse(raw) as SidecarMessage
    } catch {
      return
    }

    if (message.type === 'event') {
      for (const listener of listeners) listener(message.event.name, message.event.payload)
      return
    }

    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    window.clearTimeout(entry.timer)

    if (message.ok) {
      entry.resolve(message.result as never)
    } else {
      entry.reject(new Error(message.error ?? 'the agent sidecar reported no reason'))
    }
  }

  return {
    get isConnected(): boolean {
      return socket?.readyState === WebSocket.OPEN
    },

    connect(info: AgentSidecarInfo): Promise<void> {
      if (socket?.readyState === WebSocket.OPEN) return Promise.resolve()

      return new Promise((resolve, reject) => {
        // The token is the handshake credential; the sidecar rejects the
        // upgrade without it.
        const next = new WebSocket(
          `ws://127.0.0.1:${info.port}?token=${encodeURIComponent(info.token)}`
        )
        socket = next

        next.addEventListener('message', (event) => {
          handleMessage(typeof event.data === 'string' ? event.data : '')
        })
        next.addEventListener('open', () => resolve())
        next.addEventListener('error', () => {
          reject(new Error('could not connect to the agent sidecar'))
        })
        next.addEventListener('close', () => {
          if (socket === next) socket = null
          settleAllPending(new Error('the agent sidecar connection closed'))
        })
      })
    },

    request<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      const active = socket
      if (active?.readyState !== WebSocket.OPEN) {
        return Promise.reject(new Error('the agent sidecar is not connected'))
      }

      const id = `req-${nextRequestId++}`
      return new Promise<T>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          pending.delete(id)
          reject(new Error(`the agent sidecar did not answer ${command} in time`))
        }, REQUEST_TIMEOUT_MS)

        pending.set(id, {
          resolve: resolve as (value: never) => void,
          reject,
          timer
        })
        active.send(JSON.stringify({ type: 'command', id, command, args }))
      })
    },

    onEvent(listener: AgentEventListener): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    close(): void {
      socket?.close()
      socket = null
      settleAllPending(new Error('the agent sidecar connection was closed'))
    }
  }
}
