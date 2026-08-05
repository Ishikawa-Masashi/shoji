import { Sparkles } from 'lucide-react'
import { AgentSettingsFields } from './AgentSettingsFields'

/** The agent's settings, as a section of the settings page. */
export function AgentSettingsSection(): React.JSX.Element {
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

        <div className="w-2/3">
          <AgentSettingsFields />
        </div>
      </div>
    </section>
  )
}
