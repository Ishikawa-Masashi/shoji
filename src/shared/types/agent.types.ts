import type { IpcResult } from './ipc.types'

/**
 * Wire protocol between the renderer and the agent sidecar. Defined here rather
 * than on either side so a change cannot land on one half only — `src/shared`
 * is the contract layer both the renderer and the sidecar compile against.
 *
 * Requests are correlated by `id`; events are pushed and have no request.
 */
export interface SidecarRequest {
  type: 'command'
  id: string
  command: string
  args?: Record<string, unknown>
}

export interface SidecarResponse {
  type: 'response'
  id: string
  ok: boolean
  result?: unknown
  error?: string
}

export interface SidecarEvent {
  type: 'event'
  event: AgentChatEvent
}

export type SidecarMessage = SidecarResponse | SidecarEvent

/**
 * Chat events, projected from the SDK's runtime events. The SDK attaches a full
 * conversation snapshot to each one; these carry only what the UI renders.
 */
export type AgentChatEvent =
  | { name: 'chat.delta'; payload: { sessionId: string; text: string } }
  | {
      name: 'chat.tool'
      payload: {
        sessionId: string
        status: 'started' | 'finished'
        toolName: string
        input?: unknown
      }
    }
  | {
      name: 'chat.done'
      payload: {
        sessionId: string
        text: string
        inputTokens: number
        outputTokens: number
      }
    }
  | { name: 'chat.error'; payload: { sessionId: string; message: string } }
  | {
      /** A tool wants to run and needs the user's approval first. */
      name: 'chat.approval'
      payload: {
        sessionId: string
        toolCallId: string
        toolName: string
        input: unknown
      }
    }
  | {
      /** The request is settled — by the user, a timeout, or the run ending. */
      name: 'chat.approval.resolved'
      payload: { sessionId: string; toolCallId: string; approved: boolean }
    }
  | {
      /**
       * The runtime's own transcript after a run. Persisted verbatim and handed
       * back on `chat.send` so a restored conversation is one the *agent* also
       * remembers — mapping the UI's rendering back into model messages would
       * lose tool calls and their results.
       */
      name: 'chat.history'
      payload: { sessionId: string; messages: unknown[] }
    }

/** Narrow an incoming event to a known name. */
export function isAgentChatEvent(
  name: string,
  payload: unknown
): payload is AgentChatEvent['payload'] {
  return (
    typeof payload === 'object' &&
    payload !== null &&
    typeof (payload as { sessionId?: unknown }).sessionId === 'string' &&
    name.startsWith('chat.')
  )
}

/** Connection details for the agent sidecar, issued by the Rust supervisor. */
export interface AgentSidecarInfo {
  port: number
  /**
   * Shared secret for the WebSocket handshake. A local socket is reachable by
   * anything running as this user, so this — not the origin header — is what
   * authenticates the renderer.
   */
  token: string
}

/** Reported by the sidecar's `health` command; proves the SDK loaded there. */
export interface AgentHealth {
  sdkVersion: string
  pid: number
}

/**
 * One tab's saved conversation. `history` is the runtime's own transcript,
 * opaque to the renderer and handed straight back to the sidecar so a restored
 * chat is one the agent remembers too.
 */
export interface PersistedAgentSession {
  sessionId: string
  messages: AgentMessage[]
  history: unknown[]
}

/** A tool call waiting on the user before it may run. */
export interface AgentApproval {
  toolCallId: string
  toolName: string
  input: unknown
}

/** A turn in the transcript. Tool activity is folded into the assistant turn. */
export interface AgentMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  /** Tools the assistant called during this turn, in call order. */
  toolCalls: { toolName: string; status: 'started' | 'finished' }[]
  /** Still streaming; the UI shows a caret and disables sending. */
  pending: boolean
  error?: string
}

/** Whether a key is stored. The key itself never leaves the keychain. */
export interface AgentCredentialStatus {
  provider: string
  hasApiKey: boolean
}

export interface AgentApi {
  /** Start the sidecar if needed and return how to reach it. */
  getSidecarInfo: () => Promise<IpcResult<AgentSidecarInfo>>
  getCredentialStatus: (provider?: string) => Promise<IpcResult<AgentCredentialStatus>>
  /** Store a key in the OS keychain and hand it to the sidecar. */
  setApiKey: (input: { provider?: string; apiKey: string }) => Promise<IpcResult<void>>
  deleteApiKey: (input?: { provider?: string }) => Promise<IpcResult<void>>
}
