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
