import type { IpcResult } from './ipc.types'

/** How a path changed, as reported by libgit2. */
export type GitFileChange =
  | 'added'
  | 'modified'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'typechange'
  | 'conflicted'
  | 'unknown'

/**
 * A path's state in the index or working tree. A path appears twice when it has
 * both staged and unstaged changes.
 */
export interface GitFileStatus {
  /** Repository-relative path, forward-slashed. */
  path: string
  status: GitFileChange
  staged: boolean
}

/** HEAD summary shown in the panel header. */
export interface GitHead {
  /** Branch name, or the short commit id when HEAD is detached. */
  branch: string
  detached: boolean
  /** Upstream tracking branch, when the current branch has one. */
  upstream: string | null
  /** Commits ahead of / behind the upstream. Zero without an upstream. */
  ahead: number
  behind: number
}

/** One refresh's worth of repository state. */
export interface GitRepoStatus {
  /** Absolute path of the working tree root. */
  rootPath: string
  head: GitHead
  files: GitFileStatus[]
}

/** One segment of the history graph drawn beside a commit row. */
export interface GitGraphLine {
  /** True for the half above the commit dot, false for the half below. */
  upper: boolean
  from: number
  to: number
  color: number
}

export interface GitCommit {
  id: string
  message: string
  author: string
  email: string
  /** Unix seconds, as a string. */
  timestamp: string
  parents: string[]
  branches: string[]
  tags: string[]
  /** Column this commit occupies in the history graph. */
  lane: number
  lines: GitGraphLine[]
}

/** '+' added, '-' removed, ' ' context, 'H' hunk header. */
export type GitDiffOrigin = '+' | '-' | ' ' | 'H'

export interface GitDiffLine {
  oldLineno: number | null
  newLineno: number | null
  origin: GitDiffOrigin
  content: string
}

/** The two sides of a change, for a side-by-side diff view. */
export interface GitFileVersions {
  /** Left side: HEAD when staged, the index otherwise. Empty for an addition. */
  original: string
  /** Right side: the index when staged, the working tree otherwise. Empty for a deletion. */
  modified: string
  /** Either side is binary, so the strings are empty and no diff can be shown. */
  binary: boolean
}

/** A file touched by a commit, with its per-line diff. */
export interface GitCommitFile {
  path: string
  oldPath: string | null
  status: GitFileChange
  additions: number
  deletions: number
  lines: GitDiffLine[]
}

/**
 * Error codes returned by the git commands. `NOT_A_REPOSITORY` is the one
 * callers branch on — a project outside a working tree is a state to render,
 * not a failure to report.
 */
export const GitErrorCodes = {
  NOT_A_REPOSITORY: 'GIT_NOT_A_REPOSITORY',
  STATUS_FAILED: 'GIT_STATUS_FAILED',
  DIFF_FAILED: 'GIT_DIFF_FAILED',
  STAGE_FAILED: 'GIT_STAGE_FAILED',
  UNSTAGE_FAILED: 'GIT_UNSTAGE_FAILED',
  DISCARD_FAILED: 'GIT_DISCARD_FAILED',
  COMMIT_FAILED: 'GIT_COMMIT_FAILED',
  LOG_FAILED: 'GIT_LOG_FAILED',
  COMMIT_DIFF_FAILED: 'GIT_COMMIT_DIFF_FAILED'
} as const

export type GitErrorCode = (typeof GitErrorCodes)[keyof typeof GitErrorCodes]

/**
 * Source-control operations. Every call takes `path` — any directory inside the
 * working tree — and the backend rediscovers the repository from it.
 */
export interface GitApi {
  isRepository: (path: string) => Promise<IpcResult<boolean>>
  getStatus: (path: string) => Promise<IpcResult<GitRepoStatus>>
  /** Both sides of the change as text, for the side-by-side view. */
  getFileVersions: (
    path: string,
    filePath: string,
    staged: boolean
  ) => Promise<IpcResult<GitFileVersions>>
  /** Stages every path in one index write. */
  stageFiles: (path: string, filePaths: string[]) => Promise<IpcResult<void>>
  unstageFiles: (path: string, filePaths: string[]) => Promise<IpcResult<void>>
  /** Restores the working tree from the index; deletes untracked files. */
  discardFile: (path: string, filePath: string) => Promise<IpcResult<void>>
  /** Commits the staged changes and resolves to the new commit id. */
  commit: (path: string, message: string, amend: boolean) => Promise<IpcResult<string>>
  getCommits: (path: string, limit: number) => Promise<IpcResult<GitCommit[]>>
  getCommitDiff: (path: string, commitId: string) => Promise<IpcResult<GitCommitFile[]>>
}
