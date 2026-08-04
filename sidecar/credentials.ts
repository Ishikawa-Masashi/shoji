/**
 * The agent's API keys, held in memory only.
 *
 * Rust owns the durable copy (the OS keychain) and pushes them down stdin; this
 * process never writes them anywhere. Keeping every provider's key here means
 * switching provider in settings costs nothing — the key is already present.
 *
 * The environment is still read as a fallback so
 * `ANTHROPIC_API_KEY=… bun run sidecar/index.ts` keeps working in development.
 */
import { getProviderCollectionSync } from '@cline/llms'
import type { SidecarCredentials } from './protocol'

const pushedKeys: Record<string, string> = {}

/**
 * Merge in what Rust sent. Entries arrive one at a time as the user edits them,
 * and a null value is how a deleted key is withdrawn from a running sidecar.
 */
export function setCredentials(credentials: SidecarCredentials): void {
  for (const [provider, apiKey] of Object.entries(credentials.keys ?? {})) {
    if (apiKey) {
      pushedKeys[provider] = apiKey
    } else {
      delete pushedKeys[provider]
    }
  }
}

/** The key for `provider`, or null when none is stored. */
export function apiKeyFor(provider: string): string | null {
  const pushed = pushedKeys[provider]
  if (pushed) return pushed

  // The SDK knows each provider's conventional variable names, so this stays a
  // lookup rather than growing a branch per provider.
  for (const name of environmentNames(provider)) {
    const value = process.env[name]
    if (value) return value
  }
  return null
}

function environmentNames(provider: string): readonly string[] {
  try {
    return getProviderCollectionSync(provider)?.provider.env ?? []
  } catch {
    // An id the SDK does not know has no conventional variable either.
    return []
  }
}
