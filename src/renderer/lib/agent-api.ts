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
import { AGENT_PROVIDER_IDS } from '@shared/types/agent.types'
import type { AgentApi, AgentHealth } from '@shared/types/agent.types'

/** Credential and sidecar operations. The socket half is the functions below. */
export const agentApi: AgentApi = createTauriAgentApi()

const nativeApi: AgentApi = agentApi
const client: AgentSidecarClient = createAgentSidecarClient()

/**
 * In flight, so two panels sending their first prompt at once share one
 * connection instead of racing to open a second socket and re-push the keys.
 */
let connecting: Promise<void> | null = null

/**
 * Bring up the sidecar and connect to it. Safe to call repeatedly — starting is
 * idempotent in Rust and connecting is a no-op once the socket is open.
 */
export async function connectAgent(): Promise<void> {
  if (client.isConnected) return
  connecting ??= openConnection().finally(() => {
    connecting = null
  })
  return connecting
}

async function openConnection(): Promise<void> {
  const info = await nativeApi.getSidecarInfo()
  if (!info.success) {
    throw new Error(info.error ?? 'could not start the agent sidecar')
  }

  // Both are needed before anyone can send, and neither waits on the other: the
  // keys travel Rust → sidecar stdin, not over this socket. Pushing here rather
  // than at spawn keeps the provider list in one place — the renderer's registry.
  const [, pushed] = await Promise.all([
    client.connect(info.data),
    nativeApi.pushCredentials(AGENT_PROVIDER_IDS)
  ])
  if (!pushed.success) {
    // Not fatal — the sidecar may still have keys from the environment — but a
    // silent failure here looks like "the agent forgot my key".
    console.warn('[agent] could not hand the stored keys over:', pushed.error)
  }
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

