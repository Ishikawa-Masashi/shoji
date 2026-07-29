/**
 * Git API Singleton
 *
 * The seam the source-control sidebar talks to. Components and stores import
 * this facade, never `tauri-git-api` directly, so renderer tests can replace
 * the whole thing with `vi.mock('@/lib/api', ...)`.
 *
 * Usage:
 *   import { gitApi } from '@/lib/api'
 *   const result = await gitApi.getStatus(project.path)
 */

import { createTauriGitApi } from './tauri-git-api'
import type { GitApi } from '@shared/types/git.types'

export const gitApi: GitApi = createTauriGitApi()
