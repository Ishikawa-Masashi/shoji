import { invoke } from '@tauri-apps/api/core'
import type { IpcResult } from '@shared/types/ipc.types'
import { AGENT_PROVIDERS } from '@shared/types/agent.types'
import type {
  AgentApi,
  AgentCredentialStatus,
  AgentSidecarInfo
} from '@shared/types/agent.types'

/**
 * Native half of the agent adapter: asks Rust for the sidecar's port and token,
 * which starts the sidecar on first call.
 */
export function createTauriAgentApi(): AgentApi {
  return {
    async getSidecarInfo(): Promise<IpcResult<AgentSidecarInfo>> {
      try {
        return await invoke<IpcResult<AgentSidecarInfo>>('agent_sidecar_info')
      } catch (cause) {
        return {
          success: false,
          error: cause instanceof Error ? cause.message : String(cause),
          code: 'SIDECAR_START_FAILED'
        }
      }
    },

    async getCredentialStatus(
      provider: string
    ): Promise<IpcResult<AgentCredentialStatus>> {
      return invokeAgent('agent_credentials_status', { provider })
    },

    async setApiKey(input: {
      provider: string
      apiKey: string
    }): Promise<IpcResult<void>> {
      return invokeAgent('agent_credentials_set', {
        ...input,
        providers: AGENT_PROVIDERS.map((provider) => provider.id)
      })
    },

    async deleteApiKey(input: { provider: string }): Promise<IpcResult<void>> {
      return invokeAgent('agent_credentials_delete', {
        ...input,
        providers: AGENT_PROVIDERS.map((provider) => provider.id)
      })
    },

    async pushCredentials(providers: string[]): Promise<IpcResult<void>> {
      return invokeAgent('agent_credentials_push', { providers })
    }
  }
}

/** Tauri rejects rather than returning an IpcResult when a command throws. */
async function invokeAgent<T>(
  command: string,
  args: Record<string, unknown>
): Promise<IpcResult<T>> {
  try {
    return await invoke<IpcResult<T>>(command, args)
  } catch (cause) {
    return {
      success: false,
      error: cause instanceof Error ? cause.message : String(cause),
      code: 'AGENT_COMMAND_FAILED'
    }
  }
}
