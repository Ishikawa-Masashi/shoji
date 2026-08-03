import { useEffect, useRef } from 'react'
import { persistenceApi } from '@/lib/api'
import { useAgentStore } from '@/stores/agent-store'
import type { PersistedAgentSession } from '@shared/types/agent.types'

/**
 * Saves agent transcripts per project.
 *
 * Only the conversation is stored — never an in-flight run or a pending
 * approval. Restoring one of those would resurrect a prompt for a tool call
 * that no longer exists, and the user could approve a write nothing is waiting
 * for.
 */
function agentChatsKey(projectId: string): string {
  return `agent-chats/${projectId}`
}

interface PersistedAgentChats {
  sessions: PersistedAgentSession[]
}

export function useAgentPersistence(projectId: string): void {
  const restoredProjectRef = useRef('')

  // Load when the project changes. Guarded by a run id so a slow read for the
  // previous project cannot land on top of the new one.
  useEffect(() => {
    if (!projectId || projectId === restoredProjectRef.current) return
    restoredProjectRef.current = projectId

    let cancelled = false
    void (async () => {
      const result = await persistenceApi.read<PersistedAgentChats>(agentChatsKey(projectId))
      if (cancelled) return
      useAgentStore.getState().hydrate(
        result.success && result.data?.sessions ? result.data.sessions : []
      )
    })()

    return () => {
      cancelled = true
    }
  }, [projectId])

  // Save when the store says something worth saving changed. Subscribing to
  // `sessions` instead would fire on every streamed token: that map is rebuilt
  // per delta, so the write would be rebuilt and re-queued thousands of times
  // for one reply.
  useEffect(() => {
    if (!projectId) return

    return useAgentStore.subscribe((state, previous) => {
      if (state.persistRevision === previous.persistRevision) return
      if (restoredProjectRef.current !== projectId) return
      void persistenceApi.writeDebounced(agentChatsKey(projectId), {
        sessions: useAgentStore.getState().snapshot()
      })
    })
  }, [projectId])
}
