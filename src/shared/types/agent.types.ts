import type { IpcResult } from './ipc.types'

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
  workspaceRoot: string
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

export interface AgentApi {
  /** Start the sidecar if needed and return how to reach it. */
  getSidecarInfo: () => Promise<IpcResult<AgentSidecarInfo>>
}
