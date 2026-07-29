import { invoke } from '@tauri-apps/api/core'
import type { InvokeArgs } from '@tauri-apps/api/core'
import type { IpcResult } from '@shared/types/ipc.types'
import type {
  GitApi,
  GitCommit,
  GitCommitFile,
  GitFileVersions,
  GitRepoStatus
} from '@shared/types/git.types'
import { isTauriContext } from './tauri-runtime'

/**
 * Invoke a git command, turning a thrown IPC error into the same
 * `IpcResult` shape the backend returns, so callers only branch on `success`.
 */
async function invokeGit<T>(command: string, args?: InvokeArgs): Promise<IpcResult<T>> {
  if (!isTauriContext()) {
    return { success: false, error: 'Git is only available in the desktop app', code: 'NO_TAURI' }
  }

  try {
    return await invoke<IpcResult<T>>(command, args)
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      code: 'INVOKE_ERROR'
    }
  }
}

export function createTauriGitApi(): GitApi {
  return {
    isRepository: (path) => invokeGit<boolean>('git_is_repository', { path }),

    getStatus: (path) => invokeGit<GitRepoStatus>('git_get_status', { path }),

    getFileVersions: (path, filePath, staged) =>
      invokeGit<GitFileVersions>('git_get_file_versions', { path, filePath, staged }),

    stageFiles: (path, filePaths) => invokeGit<void>('git_stage_files', { path, filePaths }),

    unstageFiles: (path, filePaths) =>
      invokeGit<void>('git_unstage_files', { path, filePaths }),

    discardFile: (path, filePath) => invokeGit<void>('git_discard_file', { path, filePath }),

    commit: (path, message, amend) => invokeGit<string>('git_commit', { path, message, amend }),

    getCommits: (path, limit) => invokeGit<GitCommit[]>('git_get_commits', { path, limit }),

    getCommitDiff: (path, commitId) =>
      invokeGit<GitCommitFile[]>('git_get_commit_diff', { path, commitId })
  }
}
