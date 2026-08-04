/**
 * Sidecar-local protocol details.
 *
 * The wire types themselves live in `src/shared/types/agent.types.ts` so the
 * renderer and the sidecar compile against one definition.
 */

/**
 * Printed to stdout once the server is listening. Rust parses this to learn the
 * port, which is ephemeral so two app instances never contend for one.
 */
export const READY_PREFIX = 'TERMUL_SIDECAR_READY '

export interface SidecarReady {
  port: number
}

/**
 * Prefix of a stdin line carrying the agent's credentials.
 *
 * They arrive over stdin rather than the WebSocket so the API key never passes
 * through the webview: Rust reads it from the OS keychain and writes it down
 * the channel it already holds open as the orphan guard.
 */
export const CREDENTIALS_PREFIX = 'TERMUL_SIDECAR_CREDENTIALS '

/**
 * API keys by provider id, merged into what the sidecar already holds. A null
 * value withdraws one; a provider that is simply absent is left alone.
 */
export interface SidecarCredentials {
  keys?: Record<string, string | null>
}
