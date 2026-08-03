/**
 * Chat sessions.
 *
 * The SDK attaches a full `AgentRuntimeStateSnapshot` to every event, including
 * one per streamed token. Forwarding that verbatim would push the whole
 * conversation over the socket on each delta, so events are projected down to
 * what the UI actually renders.
 */
import { Agent } from '@cline/sdk'
import { createApprovalRegistry } from './approvals'
import { createWorkspaceTools, TOOL_POLICIES } from './tools'
import type { AgentChatEvent } from './protocol'

/** Where credentials come from. Nothing is written to disk by this app. */
const API_KEY_ENV = 'ANTHROPIC_API_KEY'

const DEFAULT_PROVIDER = 'anthropic'
const DEFAULT_MODEL = 'claude-sonnet-4-6'

const SYSTEM_PROMPT = [
  'You are a coding assistant embedded in the Termul workspace shell.',
  'You can read files and list directories inside the open workspace.',
  'Prefer inspecting the workspace over guessing. Be concise.'
].join(' ')

export class MissingApiKeyError extends Error {
  constructor() {
    super(
      `${API_KEY_ENV} is not set. Export it in the environment that launches Termul.`
    )
    this.name = 'MissingApiKeyError'
  }
}

type Emit = (event: AgentChatEvent) => void

export interface ChatSession {
  send: (prompt: string) => Promise<void>
  abort: () => void
  /** Answer a pending `chat.approval`. Unknown ids are ignored. */
  resolveApproval: (toolCallId: string, approved: boolean) => void
}

export function createChatSession(
  sessionId: string,
  workspaceRoot: string,
  emit: Emit,
  /** Transcript from a previous app run, as emitted by `chat.history`. */
  history?: unknown[]
): ChatSession {
  const apiKey = process.env[API_KEY_ENV]
  if (!apiKey) throw new MissingApiKeyError()

  const approvals = createApprovalRegistry({
    onSettled: (toolCallId, approved) =>
      emit({ name: 'chat.approval.resolved', payload: { sessionId, toolCallId, approved } })
  })

  const agent = new Agent({
    providerId: process.env.TERMUL_AGENT_PROVIDER ?? DEFAULT_PROVIDER,
    modelId: process.env.TERMUL_AGENT_MODEL ?? DEFAULT_MODEL,
    apiKey,
    systemPrompt: SYSTEM_PROMPT,
    tools: createWorkspaceTools(workspaceRoot),
    toolPolicies: TOOL_POLICIES,
    requestToolApproval: async (request) => {
      emit({
        name: 'chat.approval',
        payload: {
          sessionId,
          toolCallId: request.toolCallId,
          toolName: request.toolName,
          input: request.input
        }
      })
      const approved = await approvals.request(request.toolCallId)
      return {
        approved,
        reason: approved ? undefined : 'the user declined this tool call'
      }
    }
  })

  agent.subscribe((event) => {
      switch (event.type) {
        case 'assistant-text-delta':
          emit({ name: 'chat.delta', payload: { sessionId, text: event.text } })
          break
        case 'tool-started':
          emit({
            name: 'chat.tool',
            payload: {
              sessionId,
              status: 'started',
              toolName: event.toolCall.toolName,
              input: event.toolCall.input
            }
          })
          break
        case 'tool-finished':
          emit({
            name: 'chat.tool',
            payload: { sessionId, status: 'finished', toolName: event.toolCall.toolName }
          })
          break
        case 'run-finished':
          emit({
            name: 'chat.done',
            payload: {
              sessionId,
              text: event.result.outputText,
              inputTokens: event.result.usage.inputTokens,
              outputTokens: event.result.usage.outputTokens
            }
          })
          break
        case 'run-failed':
          emit({
            name: 'chat.error',
            payload: { sessionId, message: event.error.message }
          })
          break
        default:
          break
      }
  })

  // Restoring counts as having run: the next prompt continues the conversation
  // rather than starting a fresh one.
  let hasRun = false
  if (history && history.length > 0) {
    agent.restore(history as Parameters<typeof agent.restore>[0])
    hasRun = true
  }

  function publishHistory(): void {
    emit({
      name: 'chat.history',
      payload: { sessionId, messages: [...agent.snapshot().messages] }
    })
  }

  return {
    async send(prompt: string): Promise<void> {
      try {
        // `continue` keeps the conversation; `run` starts one.
        if (hasRun) {
          await agent.continue(prompt)
        } else {
          hasRun = true
          await agent.run(prompt)
        }
      } catch (cause) {
        // A throw here is a failure the runtime did not report as an event
        // (bad credentials, network); the UI still needs to hear about it.
        emit({
          name: 'chat.error',
          payload: {
            sessionId,
            message: cause instanceof Error ? cause.message : String(cause)
          }
        })
      } finally {
        // Published even on failure: a run that errored partway still moved the
        // conversation, and losing that would silently rewind it.
        publishHistory()
      }
    },

    abort(): void {
      // Anything still waiting on the user would otherwise never resolve, since
      // the run that asked for it is gone.
      approvals.refuseAll()
      agent.abort('cancelled by the user')
    },

    resolveApproval(toolCallId: string, approved: boolean): void {
      approvals.settle(toolCallId, approved)
    }
  }
}
