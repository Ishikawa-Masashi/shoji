import { useEffect, useRef } from 'react'
import { persistenceApi } from '@/lib/api'
import { useAgentStore } from '@/stores/agent-store'
import type { PersistedAgentSession } from '@shared/types/agent.types'

/**
 * Saves agent transcripts per folder.
 *
 * Only the conversation is stored — never an in-flight run or a pending
 * approval. Restoring one of those would resurrect a prompt for a tool call
 * that no longer exists, and the user could approve a write nothing is waiting
 * for.
 */
function agentChatsKey(folderId: string): string {
  return `agent-chats/${folderId}`
}

interface PersistedAgentChats {
  sessions: PersistedAgentSession[]
}

export function useAgentPersistence(folderId: string): void {
  const restoredFolderRef = useRef('')

  // Load when the folder changes. Guarded by a run id so a slow read for the
  // previous folder cannot land on top of the new one.
  useEffect(() => {
    if (!folderId || folderId === restoredFolderRef.current) return
    restoredFolderRef.current = folderId

    let cancelled = false
    void (async () => {
      const result = await persistenceApi.read<PersistedAgentChats>(agentChatsKey(folderId))
      if (cancelled) return
      useAgentStore.getState().hydrate(
        result.success && result.data?.sessions ? result.data.sessions : []
      )
    })()

    return () => {
      cancelled = true
    }
  }, [folderId])

  // Save when the store says something worth saving changed. Subscribing to
  // `sessions` instead would fire on every streamed token: that map is rebuilt
  // per delta, so the write would be rebuilt and re-queued thousands of times
  // for one reply.
  useEffect(() => {
    if (!folderId) return

    return useAgentStore.subscribe((state, previous) => {
      if (state.persistRevision === previous.persistRevision) return
      if (restoredFolderRef.current !== folderId) return
      void persistenceApi.writeDebounced(agentChatsKey(folderId), {
        sessions: useAgentStore.getState().snapshot()
      })
    })
  }, [folderId])
}
