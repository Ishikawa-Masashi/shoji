import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Send, Square, Wrench } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAgentActions, useAgentSession } from '@/stores/agent-store'
import type { AgentMessage } from '@shared/types/agent.types'

interface AgentPanelProps {
  /** One transcript per agent tab. */
  sessionId: string
  isVisible: boolean
}

export function AgentPanel({ sessionId, isVisible }: AgentPanelProps): React.JSX.Element {
  const { messages, isRunning } = useAgentSession(sessionId)
  const { send, abort } = useAgentActions()
  const [draft, setDraft] = useState('')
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
  }, [messages])

  useEffect(() => {
    if (isVisible) inputRef.current?.focus()
  }, [isVisible])

  const submit = useCallback((): void => {
    const prompt = draft
    if (!prompt.trim() || isRunning) return
    setDraft('')
    void send(sessionId, prompt)
  }, [draft, isRunning, send, sessionId])

  return (
    <div className="flex flex-col h-full w-full bg-background" data-testid="agent-panel">
      <div
        ref={transcriptRef}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4"
      >
        {messages.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Ask about this workspace. The agent can read files and list directories
            inside it.
          </p>
        ) : (
          messages.map((message) => <Turn key={message.id} message={message} />)
        )}
      </div>

      <div className="shrink-0 border-t border-border p-2 flex items-end gap-2">
        <textarea
          ref={inputRef}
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
            disabled={!draft.trim()}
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

function Turn({ message }: { message: AgentMessage }): React.JSX.Element {
  const isUser = message.role === 'user'

  return (
    <div className={cn('flex flex-col gap-1', isUser && 'items-end')}>
      <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
        {isUser ? 'You' : 'Agent'}
      </span>

      {message.toolCalls.length > 0 && (
        <div className="flex flex-col gap-0.5 w-full">
          {message.toolCalls.map((call, index) => (
            <span
              key={`${call.toolName}-${index}`}
              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground"
            >
              {call.status === 'started' ? (
                <Loader2 size={11} className="animate-spin" />
              ) : (
                <Wrench size={11} />
              )}
              {call.toolName}
            </span>
          ))}
        </div>
      )}

      <div
        className={cn(
          'text-sm whitespace-pre-wrap break-words rounded-md px-3 py-2 max-w-full',
          isUser ? 'bg-secondary/60 text-foreground' : 'text-foreground'
        )}
      >
        {message.text}
        {message.pending && !message.text && (
          <Loader2 size={13} className="animate-spin text-muted-foreground" />
        )}
      </div>

      {message.error && (
        <p className="text-[11px] text-destructive px-3" role="alert">
          {message.error}
        </p>
      )}
    </div>
  )
}
