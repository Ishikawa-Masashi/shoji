import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { agentApi } from '@/lib/agent-api'
import { useAgentStore } from '@/stores/agent-store'

/**
 * The last answer the keychain gave for each provider.
 *
 * Shown immediately on the next mount while a fresh lookup runs: the agent's
 * settings drawer unmounts when it closes, and without this every open flickers
 * through "Checking your keychain…" for a value that almost never changes.
 */
const lastKnownStatus = new Map<string, boolean>()

export interface AgentCredentials {
  /** `null` while the first lookup for this provider is in flight. */
  hasApiKey: boolean | null
  isSaving: boolean
  save: (apiKey: string) => Promise<boolean>
  remove: () => Promise<void>
}

/**
 * The agent's stored API key for one provider.
 *
 * A key change has to reach conversations already open, whose sidecar sessions
 * were built with the old one, so both writes release them — the next prompt
 * rebuilds.
 */
export function useAgentCredentials(provider: string): AgentCredentials {
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(
    () => lastKnownStatus.get(provider) ?? null
  )
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    // Whatever was true last time, until the keychain says otherwise.
    setHasApiKey(lastKnownStatus.get(provider) ?? null)

    void agentApi.getCredentialStatus(provider).then((result) => {
      const stored = result.success ? result.data.hasApiKey : false
      lastKnownStatus.set(provider, stored)
      if (!cancelled) setHasApiKey(stored)
    })

    return () => {
      cancelled = true
    }
  }, [provider])

  const releaseOpenSessions = useCallback(async () => {
    const { sessions, release } = useAgentStore.getState()
    await Promise.all([...sessions.keys()].map((sessionId) => release(sessionId)))
  }, [])

  const save = useCallback(
    async (apiKey: string): Promise<boolean> => {
      if (!apiKey.trim()) return false
      setIsSaving(true)
      try {
        const result = await agentApi.setApiKey({ provider, apiKey })
        if (!result.success) {
          toast.error(result.error ?? 'Could not save the API key')
          return false
        }
        // A success means a key is stored; asking the keychain again would only
        // confirm what we just did.
        lastKnownStatus.set(provider, true)
        setHasApiKey(true)
        await releaseOpenSessions()
        toast.success('API key saved to your keychain')
        return true
      } finally {
        setIsSaving(false)
      }
    },
    [provider, releaseOpenSessions]
  )

  const remove = useCallback(async () => {
    const result = await agentApi.deleteApiKey({ provider })
    if (!result.success) {
      toast.error(result.error ?? 'Could not delete the API key')
      return
    }
    lastKnownStatus.set(provider, false)
    setHasApiKey(false)
    await releaseOpenSessions()
    toast.success('API key removed')
  }, [provider, releaseOpenSessions])

  return { hasApiKey, isSaving, save, remove }
}
