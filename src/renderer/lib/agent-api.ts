/**
 * Agent API facade.
 *
 * Components and stores use this rather than the Tauri command or the socket
 * directly, so they stay testable in jsdom — the same seam every other native
 * capability in `lib/` sits behind.
 */
import { createTauriAgentApi } from './tauri-agent-api'
import { createAgentSidecarClient } from './agent-sidecar-client'
import type { AgentEventListener, AgentSidecarClient } from './agent-sidecar-client'
import { AGENT_PROVIDERS } from '@shared/types/agent.types'
import type { AgentApi, AgentHealth } from '@shared/types/agent.types'

/** Credential and sidecar operations. The socket half is the functions below. */
export const agentApi: AgentApi = createTauriAgentApi()

const nativeApi: AgentApi = agentApi
const client: AgentSidecarClient = createAgentSidecarClient()

/**
 * Bring up the sidecar and connect to it. Safe to call repeatedly — starting is
 * idempotent in Rust and connecting is a no-op once the socket is open.
 */
export async function connectAgent(): Promise<void> {
  if (client.isConnected) return

  const info = await nativeApi.getSidecarInfo()
  if (!info.success) {
    throw new Error(info.error ?? 'could not start the agent sidecar')
  }
  await client.connect(info.data)

  // Hand over the stored keys before anyone can send. Doing it here rather than
  // at spawn keeps the provider list in one place — the renderer's registry.
  await nativeApi.pushCredentials(AGENT_PROVIDERS.map((provider) => provider.id))
}

/** Round-trips the sidecar, confirming the Cline SDK loaded in that process. */
export async function getAgentHealth(): Promise<AgentHealth> {
  await connectAgent()
  return client.request<AgentHealth>('health')
}

/**
 * Queue a prompt. Resolves once the run has started — the answer arrives as
 * `chat.delta` events, so callers stream rather than await the whole reply.
 */
export async function sendAgentPrompt(
  sessionId: string,
  prompt: string,
  /** Absolute path the agent's tools are confined to — the active project. */
  workspaceRoot: string,
  /** Chosen in settings; neither is a secret, so both travel with the prompt. */
  provider: string,
  model: string,
  /** Restored transcript, sent only so the sidecar can rehydrate a new session. */
  history?: unknown[]
): Promise<void> {
  await connectAgent()
  await client.request('chat.send', {
    sessionId,
    prompt,
    workspaceRoot,
    provider,
    model,
    history
  })
}

export async function abortAgentRun(sessionId: string): Promise<void> {
  if (!client.isConnected) return
  await client.request('chat.abort', { sessionId })
}

/** Drop the sidecar's session, e.g. when its tab is closed. */
export async function closeAgentSession(sessionId: string): Promise<void> {
  if (!client.isConnected) return
  await client.request('chat.close', { sessionId })
}

/** Approve or refuse a tool call the agent parked on the user. */
export async function resolveAgentApproval(
  sessionId: string,
  toolCallId: string,
  approved: boolean
): Promise<void> {
  await client.request('chat.approve', { sessionId, toolCallId, approved })
}

export function onAgentEvent(listener: AgentEventListener): () => void {
  return client.onEvent(listener)
}

