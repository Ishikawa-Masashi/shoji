/**
 * Wire protocol between the renderer and the agent sidecar.
 *
 * The sidecar hosts `@cline/sdk`, which needs a Node/Bun runtime and so cannot
 * run in the webview or inside the Rust process. Requests are correlated by
 * `id`; events are pushed by the sidecar and have no request.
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
  event: { name: string; payload: unknown }
}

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
      /** A tool wants to run and its policy says to ask first. */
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

export type SidecarMessage = SidecarResponse | SidecarEvent

/** Payload of the `health` command — proves the SDK loaded in the sidecar. */
export interface SidecarHealth {
  sdkVersion: string
  pid: number
  workspaceRoot: string
}

/**
 * Printed to stdout once the server is listening. Rust parses this to learn the
 * port, which is ephemeral so two app instances never contend for one.
 */
export const READY_PREFIX = 'TERMUL_SIDECAR_READY '

export interface SidecarReady {
  port: number
}
