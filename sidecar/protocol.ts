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
