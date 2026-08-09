import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Check, Loader2, Send, Settings2, Sparkles, Square, Wrench, X } from 'lucide-react'
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationViewport,
  Message,
  MessageContent,
  ToolActivity,
  ToolActivityTrigger
} from '@cline/ui/components/agent-chat'
import { useAgentActions, useAgentSession } from '@/stores/agent-store'
import { useActiveFolder } from '@/stores/folder-store'
import { useAgentModel, useAgentProvider } from '@/stores/app-settings-store'
import { AgentSettingsFields } from './AgentSettingsFields'
import { findAgentProvider } from '@shared/types/agent.types'
import type { AgentApproval, AgentMessage } from '@shared/types/agent.types'

interface AgentPanelProps {
  /** One transcript per agent surface — the sidebar's, or a tab's. */
  sessionId: string
  isVisible: boolean
}

export function AgentPanel({ sessionId, isVisible }: AgentPanelProps): React.JSX.Element {
  // The agent's tools are confined to the open folder, not to wherever the app
  // process happens to be running.
  const workspaceRoot = useActiveFolder()?.path ?? ''
  // Two selectors rather than the whole settings object: every unrelated
  // setting change would otherwise re-render the transcript.
  const provider = useAgentProvider()
  const model = useAgentModel()
  const { messages, isRunning, approvals } = useAgentSession(sessionId)
  const { send, abort, approve, release } = useAgentActions()
  const [draft, setDraft] = useState('')
  const [isSettingsOpen, setSettingsOpen] = useState(false)
  const providerLabel = findAgentProvider(provider).label
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const transcriptRef = useRef<HTMLDivElement>(null)

  // Follow the stream, but only while the user is already at the bottom, so
  // scrolling back to read does not get yanked away on the next token.
  useEffect(() => {
    const transcript = transcriptRef.current
    if (!transcript) return
    const distanceFromBottom =
      transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight
    if (distanceFromBottom < 80) {
      transcript.scrollTop = transcript.scrollHeight
    }
  }, [messages, approvals])

  useEffect(() => {
    if (isVisible) inputRef.current?.focus()
  }, [isVisible])

  // Closing the tab, or hiding the sidebar, must drop the sidecar's session too
  // — its Agent holds the transcript, any in-flight call and any parked
  // approval. The store keeps the messages and re-sends the history next time.
  useEffect(() => {
    return () => {
      void release(sessionId)
    }
  }, [release, sessionId])

  const submit = useCallback((): void => {
    const prompt = draft
    if (!prompt.trim() || isRunning || !workspaceRoot) return
    setDraft('')
    void send(sessionId, prompt, workspaceRoot, provider, model)
  }, [draft, isRunning, model, provider, send, sessionId, workspaceRoot])

  return (
    <div
      className="cline-ui-theme flex flex-col h-full w-full bg-background"
      data-testid="agent-panel"
    >
      <Conversation className="flex-1 min-h-0">
        <ConversationViewport ref={transcriptRef} className="px-3 py-3">
          <ConversationContent>
            {messages.length === 0 ? (
              <ConversationEmptyState
                icon={<Sparkles size={18} className="text-primary" />}
                title={workspaceRoot ? 'Ask about this workspace' : 'No folder open'}
                description={
                  workspaceRoot
                    ? 'The agent reads and edits files in the open folder, and asks before it writes or runs anything.'
                    : 'Open a folder on disk to use the agent.'
                }
              />
            ) : (
              messages.map((message) => <Turn key={message.id} message={message} />)
            )}

            {approvals.map((approval) => (
              <ApprovalPrompt
                key={approval.toolCallId}
                approval={approval}
                onDecide={(approved) => void approve(sessionId, approval.toolCallId, approved)}
              />
            ))}
          </ConversationContent>
        </ConversationViewport>
      </Conversation>

      {isSettingsOpen && (
        <div className="shrink-0 border-t border-border max-h-[60%] overflow-y-auto px-3 py-3">
          <AgentSettingsFields />
        </div>
      )}

      {/* Which provider and model are answering, and the way to change them: a
          wrong key or model is usually what sends you looking for settings. */}
      <button
        type="button"
        onClick={() => setSettingsOpen((open) => !open)}
        aria-expanded={isSettingsOpen}
        className="shrink-0 border-t border-border px-3 py-1.5 flex items-center gap-1.5 text-left text-muted-foreground hover:text-foreground transition-colors"
        title="Agent settings"
      >
        <Settings2 size={12} className="shrink-0" />
        <span className="text-[11px] truncate">
          {providerLabel} · {model}
        </span>
      </button>

      <div className="shrink-0 border-t border-border p-2 flex items-end gap-2">
        <textarea
          ref={inputRef}
          data-focus-target
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            // Enter sends; Shift+Enter is a newline, as in every chat box
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
          rows={2}
          placeholder="Ask about this workspace…"
          aria-label="Message the agent"
          className="flex-1 resize-none bg-secondary/40 rounded-md px-2 py-1.5 text-sm text-foreground outline-none focus:ring-1 focus:ring-primary placeholder:text-muted-foreground/60"
        />
        {isRunning ? (
          <button
            type="button"
            onClick={() => void abort(sessionId)}
            className="h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
            title="Stop"
            aria-label="Stop the agent"
          >
            <Square size={14} />
          </button>
        ) : (
          <button
            type="button"
            onClick={submit}
            disabled={!draft.trim() || !workspaceRoot}
            className="h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
            title="Send"
            aria-label="Send"
          >
            <Send size={14} />
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * A tool call the agent parked on the user. Shown inline at the end of the
 * transcript, where the user is already reading, rather than as a modal that
 * would hide the reasoning that led to it.
 *
 * Still styled locally: `@cline/ui`'s approval card exists only in its
 * unreleased 0.2.0, so there is nothing to adopt yet.
 */
function ApprovalPrompt({
  approval,
  onDecide
}: {
  approval: AgentApproval
  onDecide: (approved: boolean) => void
}): React.JSX.Element {
  const summary = describeApprovalInput(approval.input)

  return (
    <div
      className="rounded-md border border-primary/40 bg-primary/5 p-3 space-y-2"
      data-testid="agent-approval"
    >
      <p className="text-xs text-foreground">
        <span className="font-semibold">{approval.toolName}</span> wants to run
      </p>
      {summary && (
        <pre className="text-[11px] text-muted-foreground whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
          {summary}
        </pre>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onDecide(true)}
          className="inline-flex items-center gap-1 h-7 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors"
        >
          <Check size={12} />
          Approve
        </button>
        <button
          type="button"
          onClick={() => onDecide(false)}
          className="inline-flex items-center gap-1 h-7 px-3 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground text-xs transition-colors"
        >
          <X size={12} />
          Decline
        </button>
      </div>
    </div>
  )
}

/** Render a tool's arguments for review, without drowning the user in JSON. */
function describeApprovalInput(input: unknown): string {
  if (!input || typeof input !== 'object') return ''
  const record = input as Record<string, unknown>
  // A command is shown verbatim: it is the thing being approved, and any
  // reformatting would put a gap between what is shown and what runs.
  if (typeof record.command === 'string') return record.command
  if (typeof record.path === 'string' && typeof record.content === 'string') {
    return `${record.path}\n\n${record.content}`
  }
  return JSON.stringify(record, null, 2)
}

/**
 * Memoized because a streamed token replaces only the trailing message; without
 * this every turn in the transcript re-renders on each delta.
 */
const Turn = memo(function Turn({
  message
}: {
  message: AgentMessage
}): React.JSX.Element {
  return (
    <>
      {message.toolCalls.map((call, index) => (
        <ToolActivity key={`${call.toolName}-${index}`}>
          <ToolActivityTrigger
            label={call.toolName}
            status={call.status === 'started' ? 'running' : 'success'}
            icon={
              call.status === 'started' ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Wrench size={12} />
              )
            }
          />
        </ToolActivity>
      ))}

      <Message from={message.role}>
        <MessageContent>
          {message.text}
          {message.pending && !message.text && (
            <Loader2 size={13} className="animate-spin text-muted-foreground" />
          )}
        </MessageContent>
      </Message>

      {message.error && (
        <Message from="error">
          <MessageContent>
            <span role="alert">{message.error}</span>
          </MessageContent>
        </Message>
      )}
    </>
  )
})
