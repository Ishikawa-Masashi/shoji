/**
 * Agent sidecar.
 *
 * Hosts `@cline/sdk` in a Bun process because the SDK requires a Node runtime:
 * it can run neither in the webview nor inside Tauri's Rust process. The
 * renderer reaches it over a local WebSocket, which the app's existing CSP
 * already allows (`ws://localhost:*`, in place for the MCP bridge).
 *
 * Started and supervised by Rust; see `src-tauri/src/agent_sidecar.rs`.
 */
import { CORE_BUILD_VERSION } from '@cline/sdk'
import { isAbsolute } from 'node:path'
import { createChatSession } from './chat'
import { setCredentials } from './credentials'
import { CREDENTIALS_PREFIX, READY_PREFIX } from './protocol'
import type { ChatSession } from './chat'
import type {
  AgentChatEvent,
  AgentHealth,
  SidecarEvent,
  SidecarRequest,
  SidecarResponse
} from '../src/shared/types/agent.types'

/**
 * Shared secret handed to both sides by Rust. A local WebSocket is reachable by
 * anything else running as this user, and browser Origin headers are trivially
 * absent on non-browser clients, so the token — not the origin — is what
 * actually authenticates a connection.
 */
const AUTH_TOKEN = process.env.TERMUL_SIDECAR_TOKEN ?? ''

/** Defence in depth alongside the token: reject obviously foreign web origins. */
const TRUSTED_ORIGINS = new Set([
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'http://localhost:5173',
  'http://127.0.0.1:5173'
])

/** Every connected renderer; chat events are broadcast to all of them. */
const sockets = new Set<{ send: (data: string) => void }>()

const sessions = new Map<string, ChatSession>()

function broadcast(event: AgentChatEvent): void {
  const message: SidecarEvent = { type: 'event', event }
  const payload = JSON.stringify(message)
  for (const socket of sockets) socket.send(payload)
}

type Handler = (args: Record<string, unknown>) => Promise<unknown> | unknown

function requireSessionId(args: Record<string, unknown>): string {
  const sessionId = args.sessionId
  if (typeof sessionId !== 'string' || !sessionId) {
    throw new Error('sessionId is required')
  }
  return sessionId
}

const handlers: Record<string, Handler> = {
  /** Round-trips the SDK version so callers can confirm it really loaded. */
  health: (): AgentHealth => ({
    sdkVersion: CORE_BUILD_VERSION,
    pid: process.pid
  }),

  /**
   * Queue a prompt. Returns as soon as the run starts — the answer arrives as
   * `chat.delta` events, so the UI can stream instead of waiting.
   */
  'chat.send': (args) => {
    const sessionId = requireSessionId(args)
    const prompt = args.prompt
    if (typeof prompt !== 'string' || !prompt.trim()) {
      throw new Error('prompt is required')
    }

    let session = sessions.get(sessionId)
    if (!session) {
      // The root comes from the caller, never from this process's cwd: the app
      // is multi-project, and a packaged app's cwd can be `/`, which would make
      // the tools' workspace confinement meaningless.
      const workspaceRoot = args.workspaceRoot
      if (typeof workspaceRoot !== 'string' || !isAbsolute(workspaceRoot)) {
        throw new Error('workspaceRoot must be an absolute path')
      }
      // Throws when credentials are missing, which surfaces as a failed
      // response rather than a silent dead chat.
      const provider = typeof args.provider === 'string' ? args.provider : ''
      const model = typeof args.model === 'string' ? args.model : ''
      if (!provider || !model) throw new Error('provider and model are required')
      const history = Array.isArray(args.history) ? args.history : undefined
      session = createChatSession(
        sessionId,
        workspaceRoot,
        provider,
        model,
        broadcast,
        history
      )
      sessions.set(sessionId, session)
    }

    void session.send(prompt)
    return { accepted: true }
  },

  'chat.abort': (args) => {
    const sessionId = requireSessionId(args)
    sessions.get(sessionId)?.abort()
    return { aborted: true }
  },

  /**
   * Drop a session. Without this an `Agent` — its transcript, any in-flight
   * model call and any parked approval — lives until the process exits.
   */
  'chat.close': (args) => {
    const sessionId = requireSessionId(args)
    const session = sessions.get(sessionId)
    if (session) {
      session.abort()
      sessions.delete(sessionId)
    }
    return { closed: true }
  },

  /** Answer a pending approval. The parked tool call resumes or is refused. */
  'chat.approve': (args) => {
    const sessionId = requireSessionId(args)
    const toolCallId = args.toolCallId
    if (typeof toolCallId !== 'string' || !toolCallId) {
      throw new Error('toolCallId is required')
    }
    sessions.get(sessionId)?.resolveApproval(toolCallId, args.approved === true)
    return { settled: true }
  }
}

function isTrustedOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')?.trim()
  return !origin || TRUSTED_ORIGINS.has(origin)
}

function isAuthorized(request: Request): boolean {
  if (!AUTH_TOKEN) return false
  const url = new URL(request.url)
  return url.searchParams.get('token') === AUTH_TOKEN
}

function respond(id: string, ok: boolean, result?: unknown, error?: string): string {
  const message: SidecarResponse = { type: 'response', id, ok, result, error }
  return JSON.stringify(message)
}

async function handleRequest(raw: string): Promise<string | null> {
  let request: SidecarRequest
  try {
    request = JSON.parse(raw) as SidecarRequest
  } catch {
    return null
  }
  if (request.type !== 'command' || typeof request.id !== 'string') return null

  const handler = handlers[request.command]
  if (!handler) {
    return respond(request.id, false, undefined, `unknown command: ${request.command}`)
  }

  try {
    return respond(request.id, true, await handler(request.args ?? {}))
  } catch (cause) {
    return respond(
      request.id,
      false,
      undefined,
      cause instanceof Error ? cause.message : String(cause)
    )
  }
}

if (!AUTH_TOKEN) {
  console.error('TERMUL_SIDECAR_TOKEN is required; refusing to start unauthenticated')
  process.exit(1)
}

// Port 0 asks the OS for a free port, so a second app instance cannot collide
// with the first. Rust reads the chosen port off stdout.
const server = Bun.serve({
  port: Number(process.env.TERMUL_SIDECAR_PORT ?? 0),
  hostname: '127.0.0.1',
  fetch(request, bunServer) {
    if (!isTrustedOrigin(request) || !isAuthorized(request)) {
      return new Response('forbidden', { status: 403 })
    }
    if (bunServer.upgrade(request)) return undefined
    return new Response('expected a websocket upgrade', { status: 426 })
  },
  websocket: {
    open(ws) {
      sockets.add(ws)
    },
    close(ws) {
      sockets.delete(ws)
    },
    async message(ws, message) {
      const reply = await handleRequest(
        typeof message === 'string' ? message : new TextDecoder().decode(message)
      )
      if (reply) ws.send(reply)
    }
  }
})

console.log(`${READY_PREFIX}${JSON.stringify({ port: server.port })}`)

function shutdown(): void {
  server.stop(true)
  process.exit(0)
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

// Rust holds stdin open; its closing means the app is gone and so should we.
// It also uses the channel to push credentials, which is why the key never has
// to travel through the webview.
let stdinBuffer = ''
process.stdin.on('data', (chunk: Buffer | string) => {
  stdinBuffer += chunk.toString()
  let newline = stdinBuffer.indexOf('\n')
  while (newline >= 0) {
    const line = stdinBuffer.slice(0, newline).trim()
    stdinBuffer = stdinBuffer.slice(newline + 1)
    newline = stdinBuffer.indexOf('\n')

    if (!line.startsWith(CREDENTIALS_PREFIX)) continue
    try {
      const parsed = JSON.parse(line.slice(CREDENTIALS_PREFIX.length)) as {
        keys?: Record<string, string>
      }
      setCredentials(parsed.keys ?? {})
    } catch {
      // A malformed line is not worth killing the sidecar over.
    }
  }
})
process.stdin.on('close', shutdown)
process.stdin.resume()
