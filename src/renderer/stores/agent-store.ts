import { create } from 'zustand'
import { useShallow } from 'zustand/shallow'
import {
  abortAgentRun,
  closeAgentSession,
  onAgentEvent,
  resolveAgentApproval,
  sendAgentPrompt
} from '@/lib/agent-api'
import type {
  AgentApproval,
  AgentMessage,
  PersistedAgentSession
} from '@shared/types/agent.types'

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
  /** Tool calls parked on the user, oldest first. */
  approvals: AgentApproval[]
  /**
   * The runtime's own transcript, opaque here. Persisted and handed back to the
   * sidecar so a restored conversation is one the agent remembers as well.
   */
  history: unknown[]
  /** True until the restored history has been handed to the sidecar once. */
  needsRestore: boolean
  /**
   * What the sidecar's live session was started with, or undefined when it has
   * none. The sidecar fixes provider and model when it creates a session, so
   * this is what tells us a later prompt no longer matches it.
   */
  startedWith?: { provider: string; model: string }
}

interface AgentState {
  sessions: Map<string, AgentSessionState>
  /**
   * Bumped only when something worth saving changed. Streamed tokens rewrite
   * the trailing message many times a second; persisting on every one of those
   * would rebuild and re-queue a write per token for no gain.
   */
  persistRevision: number

  subscribe: () => void
  send: (
    sessionId: string,
    prompt: string,
    workspaceRoot: string,
    provider: string,
    model: string
  ) => Promise<void>
  abort: (sessionId: string) => Promise<void>
  approve: (sessionId: string, toolCallId: string, approved: boolean) => Promise<void>
  /** Drop the sidecar's session while keeping the transcript for later. */
  release: (sessionId: string) => Promise<void>
  /** Start over: drops the transcript and the sidecar's memory of it. */
  clear: (sessionId: string) => Promise<void>
  /** Replace all transcripts, e.g. after loading a project's saved chats. */
  hydrate: (sessions: PersistedAgentSession[]) => void
  /** What to persist: transcripts only, never in-flight or approval state. */
  snapshot: () => PersistedAgentSession[]
}

const EMPTY_SESSION: AgentSessionState = {
  messages: [],
  isRunning: false,
  approvals: [],
  history: [],
  needsRestore: false
}

function nextId(): string {
  return crypto.randomUUID()
}

/**
 * Module-scoped rather than store state: nothing renders from it, and putting it
 * in the store meant every subscriber woke for a flag only this file reads.
 */
let subscribed = false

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

  /** Mark the conversation as worth writing out at the next opportunity. */
  function markDirty(): void {
    set((state) => ({ persistRevision: state.persistRevision + 1 }))
  }

  return {
    sessions: new Map(),
    persistRevision: 0,

    subscribe: (): void => {
      if (subscribed) return
      subscribed = true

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
            markDirty()
            break

          case 'chat.approval':
            updateSession(data.sessionId, (session) => ({
              ...session,
              approvals: [
                ...session.approvals,
                {
                  toolCallId: String(data.toolCallId ?? ''),
                  toolName: String(data.toolName ?? ''),
                  input: data.input
                }
              ]
            }))
            break

          case 'chat.approval.resolved':
            // Also fires on timeout and on abort, so the prompt clears even
            // when the user was not the one who answered.
            updateSession(data.sessionId, (session) => ({
              ...session,
              approvals: session.approvals.filter(
                (approval) => approval.toolCallId !== data.toolCallId
              )
            }))
            break

          case 'chat.history':
            updateSession(data.sessionId, (session) => ({
              ...session,
              history: Array.isArray(data.messages) ? data.messages : session.history,
              needsRestore: false
            }))
            markDirty()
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

    send: async (
      sessionId: string,
      prompt: string,
      workspaceRoot: string,
      provider: string,
      model: string
    ): Promise<void> => {
      const trimmed = prompt.trim()
      if (!trimmed || get().sessions.get(sessionId)?.isRunning) return

      get().subscribe()

      // Settings can change between prompts, but the sidecar fixed provider and
      // model when it built the session. Dropping it makes the next prompt
      // rebuild with the new ones, carrying the history so the conversation
      // survives the switch.
      const started = get().sessions.get(sessionId)?.startedWith
      if (started && (started.provider !== provider || started.model !== model)) {
        await get().release(sessionId)
      }

      // The assistant turn is appended up front so deltas have somewhere to land.
      updateSession(sessionId, (session) => ({
        ...session,
        isRunning: true,
        messages: [
          ...session.messages,
          { id: nextId(), role: 'user', text: trimmed, toolCalls: [], pending: false },
          { id: nextId(), role: 'assistant', text: '', toolCalls: [], pending: true }
        ]
      }))
      markDirty()

      try {
        // Only the first send after a restore carries the history; afterwards
        // the sidecar owns the live conversation. Cleared here rather than on
        // the reply, so handing it over is what marks it handed over.
        const session = get().sessions.get(sessionId)
        const history = session?.needsRestore ? session.history : undefined
        if (history) {
          updateSession(sessionId, (current) => ({ ...current, needsRestore: false }))
        }
        // Recorded before the await: this is the call that makes the sidecar
        // create the session, so it is already live once the reply lands.
        updateSession(sessionId, (current) => ({
          ...current,
          startedWith: { provider, model }
        }))
        await sendAgentPrompt(sessionId, trimmed, workspaceRoot, provider, model, history)
      } catch (cause) {
        updateStreamingMessage(sessionId, (message) => ({
          ...message,
          pending: false,
          error: cause instanceof Error ? cause.message : String(cause)
        }))
        updateSession(sessionId, (session) => ({ ...session, isRunning: false }))
      }
    },

    approve: async (
      sessionId: string,
      toolCallId: string,
      approved: boolean
    ): Promise<void> => {
      // Clear optimistically: the sidecar confirms with chat.approval.resolved,
      // but the button should not stay live while that round-trips.
      updateSession(sessionId, (session) => ({
        ...session,
        approvals: session.approvals.filter(
          (approval) => approval.toolCallId !== toolCallId
        )
      }))
      await resolveAgentApproval(sessionId, toolCallId, approved).catch(() => {
        // The run is gone; nothing is waiting on the answer any more.
      })
    },

    abort: async (sessionId: string): Promise<void> => {
      await abortAgentRun(sessionId).catch(() => {
        // Already gone; the run is over either way.
      })
      updateStreamingMessage(sessionId, (message) => ({ ...message, pending: false }))
      updateSession(sessionId, (session) => ({ ...session, isRunning: false }))
    },

    release: async (sessionId: string): Promise<void> => {
      // The sidecar forgets the conversation, so the next prompt has to hand the
      // history back — otherwise reopening a chat shows messages the agent no
      // longer remembers.
      updateSession(sessionId, (session) => ({
        ...session,
        isRunning: false,
        approvals: [],
        needsRestore: session.history.length > 0,
        startedWith: undefined
      }))
      await closeAgentSession(sessionId).catch(() => {
        // Already gone; nothing to release.
      })
    },

    clear: async (sessionId: string): Promise<void> => {
      // The sidecar's session has to go too, or the agent keeps answering from
      // a conversation the user just cleared.
      await closeAgentSession(sessionId).catch(() => {
        // Already gone; nothing to release.
      })
      updateSession(sessionId, () => EMPTY_SESSION)
      markDirty()
    },

    hydrate: (persisted: PersistedAgentSession[]): void => {
      set({
        sessions: new Map(
          persisted.map((entry) => [
            entry.sessionId,
            {
              messages: entry.messages,
              history: entry.history,
              // Nothing was running when this was saved, and the sidecar has no
              // session yet — the next prompt hands the history over.
              isRunning: false,
              approvals: [],
              needsRestore: entry.history.length > 0
            }
          ])
        )
      })
    },

    snapshot: (): PersistedAgentSession[] =>
      [...get().sessions.entries()]
        .filter(([, session]) => session.messages.length > 0)
        .map(([sessionId, session]) => ({
          sessionId,
          messages: session.messages,
          history: session.history
        }))
  }
})

export function useAgentSession(sessionId: string): AgentSessionState {
  return useAgentStore(
    useShallow((state) => state.sessions.get(sessionId) ?? EMPTY_SESSION)
  )
}

export function useAgentActions(): Pick<
  AgentState,
  'send' | 'abort' | 'approve' | 'release' | 'clear'
> {
  return useAgentStore(
    useShallow((state) => ({
      send: state.send,
      abort: state.abort,
      approve: state.approve,
      release: state.release,
      clear: state.clear
    }))
  )
}
