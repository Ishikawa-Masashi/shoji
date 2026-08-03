/**
 * The agent's credentials, held in memory only.
 *
 * Rust owns the durable copy (the OS keychain) and pushes it down stdin; this
 * process never writes them anywhere. The environment is still read as a
 * fallback so `ANTHROPIC_API_KEY=… bun run sidecar/index.ts` keeps working in
 * development.
 */
import type { SidecarCredentials } from './protocol'

const DEFAULT_PROVIDER = 'anthropic'

let pushed: SidecarCredentials | null = null

export function setCredentials(next: SidecarCredentials): void {
  pushed = next
}

export function clearCredentials(): void {
  pushed = null
}

/** The credentials a new session should use, or null when there is no key. */
export function currentCredentials(): SidecarCredentials | null {
  if (pushed?.apiKey) return pushed

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return null
  return { provider: process.env.TERMUL_AGENT_PROVIDER ?? DEFAULT_PROVIDER, apiKey }
}
