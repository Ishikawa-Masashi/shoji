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
import { apiKeyFor } from './credentials'
import { createWorkspaceTools } from './tools'
import type { AgentChatEvent } from '../src/shared/types/agent.types'

const SYSTEM_PROMPT = [
  'You are a coding assistant embedded in the Termul workspace shell.',
  'You can read files and list directories inside the open workspace.',
  'Prefer inspecting the workspace over guessing. Be concise.'
].join(' ')

export class MissingApiKeyError extends Error {
  constructor(provider: string) {
    super(`No API key is set for ${provider}. Add one in Settings → Agent.`)
    this.name = 'MissingApiKeyError'
  }
}

type Emit = (event: AgentChatEvent) => void

export interface ChatSession {
  /** What this session was built with; the runtime cannot change them in place. */
  readonly provider: string
  readonly model: string
  /** The directory its tools are confined to, kept for the replacement session. */
  readonly workspaceRoot: string
  send: (prompt: string) => Promise<void>
  abort: () => void
  /** Answer a pending `chat.approval`. Unknown ids are ignored. */
  resolveApproval: (toolCallId: string, approved: boolean) => void
  /** The runtime's transcript, for seeding a session that replaces this one. */
  snapshotHistory: () => unknown[]
}

export function createChatSession(
  sessionId: string,
  workspaceRoot: string,
  /** Chosen in settings; neither is a secret, so both ride with the request. */
  provider: string,
  model: string,
  emit: Emit,
  /** Transcript from a previous app run, as emitted by `chat.history`. */
  history?: unknown[]
): ChatSession {
  const apiKey = apiKeyFor(provider)
  if (!apiKey) throw new MissingApiKeyError(provider)

  let nextApprovalId = 0
  const approvals = createApprovalRegistry({
    onSettled: (toolCallId, approved) =>
      emit({ name: 'chat.approval.resolved', payload: { sessionId, toolCallId, approved } })
  })

  const agent = new Agent({
    providerId: provider,
    modelId: model,
    apiKey,
    systemPrompt: SYSTEM_PROMPT,
    // The gate lives in the tools rather than in the SDK's policy table, so a
    // renamed tool or a changed default cannot quietly un-gate a write.
    tools: createWorkspaceTools(workspaceRoot, async (toolName, input) => {
      const toolCallId = `${sessionId}:${nextApprovalId++}`
      emit({
        name: 'chat.approval',
        payload: { sessionId, toolCallId, toolName, input }
      })
      return approvals.request(toolCallId)
    })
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

  const snapshotHistory = (): unknown[] => [...agent.snapshot().messages]

  function publishHistory(): void {
    emit({ name: 'chat.history', payload: { sessionId, messages: snapshotHistory() } })
  }

  return {
    provider,
    model,
    workspaceRoot,
    snapshotHistory,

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
