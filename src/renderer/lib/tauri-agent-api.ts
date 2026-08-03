import { invoke } from '@tauri-apps/api/core'
import type { IpcResult } from '@shared/types/ipc.types'
import type { AgentApi, AgentSidecarInfo } from '@shared/types/agent.types'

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
    }
  }
}
