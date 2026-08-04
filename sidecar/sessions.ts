/**
 * Which chat session serves a prompt.
 *
 * A session fixes its provider and model when it is built — the runtime cannot
 * swap them in place — so this is where the app's "settings changed" meets the
 * runtime's "already running". Kept apart from the socket plumbing because it
 * is a rule, not transport.
 */
import type { ChatSession } from './chat'

export interface SessionRequest {
  sessionId: string
  provider: string
  model: string
  /** Used only when there is no session yet; a rebuild keeps the current one. */
  workspaceRoot: string
  /** Transcript from a previous app run, for a session being restored. */
  history?: unknown[]
}

type CreateSession = (
  sessionId: string,
  workspaceRoot: string,
  provider: string,
  model: string,
  history?: unknown[]
) => ChatSession

export interface SessionRegistry {
  get: (sessionId: string) => ChatSession | undefined
  /** The session to send to, building or rebuilding it as needed. */
  resolve: (request: SessionRequest) => ChatSession
  /** Drop a session so its runtime, transcript and parked approvals go. */
  close: (sessionId: string) => void
}

export function createSessionRegistry(create: CreateSession): SessionRegistry {
  const sessions = new Map<string, ChatSession>()

  return {
    get: (sessionId) => sessions.get(sessionId),

    resolve({ sessionId, provider, model, workspaceRoot, history }) {
      const current = sessions.get(sessionId)

      if (current && current.provider === provider && current.model === model) {
        return current
      }

      let session: ChatSession
      if (current) {
        // Inherit the transcript so switching model continues the conversation
        // instead of starting over, and the workspace so the tools stay
        // confined to the project the conversation began in.
        current.abort()
        session = create(
          sessionId,
          current.workspaceRoot,
          provider,
          model,
          current.snapshotHistory()
        )
      } else {
        session = create(sessionId, workspaceRoot, provider, model, history)
      }

      sessions.set(sessionId, session)
      return session
    },

    close(sessionId) {
      const session = sessions.get(sessionId)
      if (!session) return
      session.abort()
      sessions.delete(sessionId)
    }
  }
}
