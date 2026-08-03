import { create } from 'zustand'
import { useShallow } from 'zustand/shallow'
import { abortAgentRun, onAgentEvent, sendAgentPrompt } from '@/lib/agent-api'
import type { AgentMessage } from '@shared/types/agent.types'

/**
 * Chat transcripts, one per agent tab.
 *
 * Deltas arrive many times a second, so they append to the last assistant
 * message in place rather than pushing a new one — the UI re-renders that one
 * message instead of the whole list.
 */
interface AgentSessionState {
  messages: AgentMessage[]
  /** A run is in flight; sending is disabled and cancelling is offered. */
  isRunning: boolean
}

interface AgentState {
  sessions: Map<string, AgentSessionState>
  /** Set once, when the first agent tab mounts. */
  isSubscribed: boolean

  subscribe: () => void
  send: (sessionId: string, prompt: string) => Promise<void>
  abort: (sessionId: string) => Promise<void>
  clear: (sessionId: string) => void
}

const EMPTY_SESSION: AgentSessionState = { messages: [], isRunning: false }

function nextId(): string {
  return crypto.randomUUID()
}

export const useAgentStore = create<AgentState>((set, get) => {
  function updateSession(
    sessionId: string,
    updater: (session: AgentSessionState) => AgentSessionState
  ): void {
    set((state) => {
      const sessions = new Map(state.sessions)
      sessions.set(sessionId, updater(sessions.get(sessionId) ?? EMPTY_SESSION))
      return { sessions }
    })
  }

  /** Apply `updater` to the trailing assistant turn, which is the streaming one. */
  function updateStreamingMessage(
    sessionId: string,
    updater: (message: AgentMessage) => AgentMessage
  ): void {
    updateSession(sessionId, (session) => {
      // The trailing assistant turn is the streaming one. Walk back rather than
      // use findLastIndex, which the project's lib target predates.
      let index = -1
      for (let i = session.messages.length - 1; i >= 0; i--) {
        if (session.messages[i].role === 'assistant') {
          index = i
          break
        }
      }
      if (index < 0) return session
      const messages = [...session.messages]
      messages[index] = updater(messages[index])
      return { ...session, messages }
    })
  }

  return {
    sessions: new Map(),
    isSubscribed: false,

    subscribe: (): void => {
      if (get().isSubscribed) return
      set({ isSubscribed: true })

      onAgentEvent((name, payload) => {
        const data = payload as { sessionId: string } & Record<string, unknown>
        if (!data?.sessionId) return

        switch (name) {
          case 'chat.delta':
            updateStreamingMessage(data.sessionId, (message) => ({
              ...message,
              text: message.text + String(data.text ?? '')
            }))
            break

          case 'chat.tool':
            updateStreamingMessage(data.sessionId, (message) => {
              const toolName = String(data.toolName ?? '')
              const status = data.status === 'finished' ? 'finished' : 'started'
              const existing = message.toolCalls.findIndex(
                (call) => call.toolName === toolName && call.status === 'started'
              )
              // A finish updates the call it belongs to instead of adding a row
              if (status === 'finished' && existing >= 0) {
                const toolCalls = [...message.toolCalls]
                toolCalls[existing] = { toolName, status }
                return { ...message, toolCalls }
              }
              return { ...message, toolCalls: [...message.toolCalls, { toolName, status }] }
            })
            break

          case 'chat.done':
            updateStreamingMessage(data.sessionId, (message) => ({
              ...message,
              // The run's final text is authoritative: it covers replies that
              // arrived without deltas.
              text: message.text || String(data.text ?? ''),
              pending: false
            }))
            updateSession(data.sessionId, (session) => ({ ...session, isRunning: false }))
            break

          case 'chat.error':
            updateStreamingMessage(data.sessionId, (message) => ({
              ...message,
              pending: false,
              error: String(data.message ?? 'the agent failed')
            }))
            updateSession(data.sessionId, (session) => ({ ...session, isRunning: false }))
            break

          default:
            break
        }
      })
    },

    send: async (sessionId: string, prompt: string): Promise<void> => {
      const trimmed = prompt.trim()
      if (!trimmed || get().sessions.get(sessionId)?.isRunning) return

      get().subscribe()

      // The assistant turn is appended up front so deltas have somewhere to land.
      updateSession(sessionId, (session) => ({
        isRunning: true,
        messages: [
          ...session.messages,
          { id: nextId(), role: 'user', text: trimmed, toolCalls: [], pending: false },
          { id: nextId(), role: 'assistant', text: '', toolCalls: [], pending: true }
        ]
      }))

      try {
        await sendAgentPrompt(sessionId, trimmed)
      } catch (cause) {
        updateStreamingMessage(sessionId, (message) => ({
          ...message,
          pending: false,
          error: cause instanceof Error ? cause.message : String(cause)
        }))
        updateSession(sessionId, (session) => ({ ...session, isRunning: false }))
      }
    },

    abort: async (sessionId: string): Promise<void> => {
      await abortAgentRun(sessionId).catch(() => {
        // Already gone; the run is over either way.
      })
      updateStreamingMessage(sessionId, (message) => ({ ...message, pending: false }))
      updateSession(sessionId, (session) => ({ ...session, isRunning: false }))
    },

    clear: (sessionId: string): void => {
      updateSession(sessionId, () => ({ messages: [], isRunning: false }))
    }
  }
})

export function useAgentSession(sessionId: string): AgentSessionState {
  return useAgentStore(
    useShallow((state) => state.sessions.get(sessionId) ?? EMPTY_SESSION)
  )
}

export function useAgentActions(): Pick<AgentState, 'send' | 'abort' | 'clear'> {
  return useAgentStore(
    useShallow((state) => ({ send: state.send, abort: state.abort, clear: state.clear }))
  )
}
