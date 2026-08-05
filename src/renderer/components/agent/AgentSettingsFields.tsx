import { useCallback, useEffect, useId, useState } from 'react'
import { Check, KeyRound, Loader2, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { agentApi } from '@/lib/agent-api'
import { useAgentStore } from '@/stores/agent-store'
import { useAppSettings } from '@/stores/app-settings-store'
import { AGENT_PROVIDERS, findAgentProvider } from '@shared/types/agent.types'
import { useUpdateAppSetting } from '@/hooks/use-app-settings'

/**
 * Provider, key and model — the whole of the agent's configuration.
 *
 * Kept apart from any one screen because it is offered in two places: the
 * settings page, and the agent panel itself, where a wrong key or model is
 * usually what sent you looking. Ids are generated so both can be mounted at
 * once without colliding.
 *
 * The API key is written to the OS keychain by Rust and handed to the sidecar
 * over its stdin, so it never passes through this webview. That is why the
 * field shows whether a key exists rather than what it is: there is nothing to
 * read back.
 */
export function AgentSettingsFields(): React.JSX.Element {
  const { agentProvider: providerId, agentModel: model } = useAppSettings()
  const updateAppSetting = useUpdateAppSetting()
  const provider = findAgentProvider(providerId)
  const fieldId = useId()
  const providerFieldId = `${fieldId}-provider`
  const keyFieldId = `${fieldId}-api-key`
  const modelFieldId = `${fieldId}-model`
  const suggestionsId = `${fieldId}-model-suggestions`
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null)
  const [draftKey, setDraftKey] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  /**
   * Typed locally and committed when the field is left. Writing per keystroke
   * would commit every prefix of the model id as a real setting — and each one
   * makes the sidecar rebuild the session on the next prompt.
   */
  const [draftModel, setDraftModel] = useState(model)

  // Switching provider replaces the model, so follow it.
  useEffect(() => {
    setDraftModel(model)
  }, [model])

  const commitModel = useCallback(() => {
    const next = draftModel.trim()
    if (!next) {
      setDraftModel(model)
      return
    }
    if (next !== model) void updateAppSetting('agentModel', next)
  }, [draftModel, model, updateAppSetting])

  const refreshStatus = useCallback(async () => {
    const result = await agentApi.getCredentialStatus(providerId)
    setHasApiKey(result.success ? result.data.hasApiKey : false)
  }, [providerId])

  // Each provider has its own key, so switching re-asks the keychain and drops
  // anything half-typed for the previous one.
  useEffect(() => {
    setHasApiKey(null)
    setDraftKey('')
    void refreshStatus()
  }, [refreshStatus])

  /**
   * A changed key must reach conversations already open, which hold a session
   * built with the old one. Releasing them makes the next prompt rebuild.
   */
  const releaseOpenSessions = useCallback(async () => {
    const { sessions, release } = useAgentStore.getState()
    await Promise.all([...sessions.keys()].map((sessionId) => release(sessionId)))
  }, [])

  const save = useCallback(async () => {
    if (!draftKey.trim()) return
    setIsSaving(true)
    try {
      const result = await agentApi.setApiKey({ provider: providerId, apiKey: draftKey })
      if (!result.success) {
        toast.error(result.error ?? 'Could not save the API key')
        return
      }
      setDraftKey('')
      // A success means a key is stored; asking the keychain again would only
      // confirm what we just did.
      setHasApiKey(true)
      await releaseOpenSessions()
      toast.success('API key saved to your keychain')
    } finally {
      setIsSaving(false)
    }
  }, [draftKey, providerId, releaseOpenSessions])

  const remove = useCallback(async () => {
    const result = await agentApi.deleteApiKey({ provider: providerId })
    if (!result.success) {
      toast.error(result.error ?? 'Could not delete the API key')
      return
    }
    setHasApiKey(false)
    await releaseOpenSessions()
    toast.success('API key removed')
  }, [providerId, releaseOpenSessions])

  return (
    <div className="space-y-5">
      <div>
        <label
          htmlFor={providerFieldId}
          className="block text-sm font-medium text-secondary-foreground mb-2"
        >
          Provider
        </label>
        <select
          id={providerFieldId}
          value={providerId}
          onChange={(event) => {
            const next = findAgentProvider(event.target.value)
            void updateAppSetting('agentProvider', next.id)
            // The old model almost certainly means nothing to the new provider,
            // so move to one that does.
            void updateAppSetting('agentModel', next.defaultModel)
          }}
          className="w-full bg-secondary/50 border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-shadow"
        >
          {AGENT_PROVIDERS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground mt-1">
          Each provider keeps its own key, so switching back does not ask you to
          enter it again.
        </p>
      </div>

      <div>
        <label
          htmlFor={keyFieldId}
          className="block text-sm font-medium text-secondary-foreground mb-2"
        >
          {provider.label} API key
        </label>

        {hasApiKey === null ? (
          <p className="text-xs text-muted-foreground">Checking your keychain…</p>
        ) : (
          <>
            {hasApiKey && (
              <p className="flex items-center gap-1.5 text-xs text-green-500 mb-2">
                <Check size={12} />
                A key is stored. Enter a new one to replace it.
              </p>
            )}
            <div className="flex items-center gap-2">
              <input
                id={keyFieldId}
                type="password"
                value={draftKey}
                onChange={(event) => setDraftKey(event.target.value)}
                placeholder={hasApiKey ? '••••••••••••' : 'sk-ant-…'}
                autoComplete="off"
                spellCheck={false}
                className="flex-1 min-w-0 bg-secondary/50 border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-shadow"
              />
              <button
                type="button"
                onClick={() => void save()}
                disabled={!draftKey.trim() || isSaving}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-40 shrink-0"
              >
                {isSaving ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <KeyRound size={13} />
                )}
                Save
              </button>
              {hasApiKey && (
                <button
                  type="button"
                  onClick={() => void remove()}
                  className="inline-flex items-center justify-center h-9 w-9 rounded-lg hover:bg-secondary text-muted-foreground hover:text-destructive transition-colors shrink-0"
                  title="Remove the stored key"
                  aria-label="Remove the stored key"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              The key is write-only here — it is never read back out of the
              keychain into this window.
            </p>
          </>
        )}
      </div>

      <div>
        <label
          htmlFor={modelFieldId}
          className="block text-sm font-medium text-secondary-foreground mb-2"
        >
          Model
        </label>
        <input
          id={modelFieldId}
          type="text"
          list={suggestionsId}
          value={draftModel}
          onChange={(event) => setDraftModel(event.target.value)}
          onBlur={commitModel}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commitModel()
          }}
          spellCheck={false}
          className="w-full bg-secondary/50 border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-shadow"
        />
        {/* Free text with suggestions: model catalogues change faster than this
            app ships, and a fixed list could not express a new one. */}
        <datalist id={suggestionsId}>
          {provider.models.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
        <p className="text-xs text-muted-foreground mt-1">
          Your next message uses it, in open conversations too.
        </p>
      </div>
    </div>
  )
}
