import { useCallback, useEffect, useState } from 'react'
import { Check, KeyRound, Loader2, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { agentApi } from '@/lib/agent-api'
import { useAgentStore } from '@/stores/agent-store'
import { useAppSettings } from '@/stores/app-settings-store'
import { useUpdateAppSetting } from '@/hooks/use-app-settings'

/**
 * The agent's settings.
 *
 * The API key is written to the OS keychain by Rust and handed to the sidecar
 * over its stdin, so it never passes through this webview. That is why the
 * field shows whether a key exists rather than what it is: there is nothing to
 * read back.
 */

const MODELS = [
  'claude-opus-4-7',
  'claude-sonnet-4-6',
  'claude-haiku-4-5-20251001'
]

export function AgentSettingsSection(): React.JSX.Element {
  const model = useAppSettings().agentModel
  const updateAppSetting = useUpdateAppSetting()
  const [hasApiKey, setHasApiKey] = useState<boolean | null>(null)
  const [draftKey, setDraftKey] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const refreshStatus = useCallback(async () => {
    const result = await agentApi.getCredentialStatus()
    setHasApiKey(result.success ? result.data.hasApiKey : false)
  }, [])

  useEffect(() => {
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
      const result = await agentApi.setApiKey({ apiKey: draftKey })
      if (!result.success) {
        toast.error(result.error ?? 'Could not save the API key')
        return
      }
      setDraftKey('')
      await releaseOpenSessions()
      await refreshStatus()
      toast.success('API key saved to your keychain')
    } finally {
      setIsSaving(false)
    }
  }, [draftKey, refreshStatus, releaseOpenSessions])

  const remove = useCallback(async () => {
    const result = await agentApi.deleteApiKey()
    if (!result.success) {
      toast.error(result.error ?? 'Could not delete the API key')
      return
    }
    await releaseOpenSessions()
    await refreshStatus()
    toast.success('API key removed')
  }, [refreshStatus, releaseOpenSessions])

  return (
    <section>
      <div className="flex items-start gap-6 border-b border-border pb-8">
        <div className="w-1/3 pt-1">
          <div className="flex items-center gap-2">
            <Sparkles size={18} className="text-primary" />
            <h2 className="text-lg font-medium text-foreground">Agent</h2>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            The coding agent in the right sidebar. Your key is stored in the
            operating system&apos;s keychain, never in this app&apos;s settings file.
          </p>
        </div>

        <div className="w-2/3 space-y-6">
          <div>
            <label
              htmlFor="agent-api-key"
              className="block text-sm font-medium text-secondary-foreground mb-2"
            >
              Anthropic API key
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
                    id="agent-api-key"
                    type="password"
                    value={draftKey}
                    onChange={(event) => setDraftKey(event.target.value)}
                    placeholder={hasApiKey ? '••••••••••••' : 'sk-ant-…'}
                    autoComplete="off"
                    spellCheck={false}
                    className="flex-1 bg-secondary/50 border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-shadow"
                  />
                  <button
                    type="button"
                    onClick={() => void save()}
                    disabled={!draftKey.trim() || isSaving}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-40"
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
                      className="inline-flex items-center justify-center h-9 w-9 rounded-lg hover:bg-secondary text-muted-foreground hover:text-destructive transition-colors"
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
              htmlFor="agent-model"
              className="block text-sm font-medium text-secondary-foreground mb-2"
            >
              Model
            </label>
            <select
              id="agent-model"
              value={model}
              onChange={(event) => void updateAppSetting('agentModel', event.target.value)}
              className="w-full bg-secondary/50 border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-shadow"
            >
              {MODELS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground mt-1">
              Applies to conversations started after the change.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
