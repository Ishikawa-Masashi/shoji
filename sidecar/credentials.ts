/**
 * The agent's API keys, held in memory only.
 *
 * Rust owns the durable copy (the OS keychain) and pushes every stored key down
 * stdin; this process never writes them anywhere. Keeping them all here means
 * switching provider in settings costs nothing — the key is already present.
 *
 * The environment is still read as a fallback so
 * `ANTHROPIC_API_KEY=… bun run sidecar/index.ts` keeps working in development.
 */

let pushedKeys: Record<string, string> = {}

export function setCredentials(keys: Record<string, string>): void {
  pushedKeys = keys
}

/** The key for `provider`, or null when none is stored. */
export function apiKeyFor(provider: string): string | null {
  const pushed = pushedKeys[provider]
  if (pushed) return pushed

  if (provider === 'anthropic' && process.env.ANTHROPIC_API_KEY) {
    return process.env.ANTHROPIC_API_KEY
  }
  return null
}
