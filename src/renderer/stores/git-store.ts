import { create } from 'zustand'
import { useShallow } from 'zustand/shallow'
import { gitApi } from '@/lib/api'
import { GitErrorCodes } from '@shared/types/git.types'
import type { IpcResult } from '@shared/types/ipc.types'
import type {
  GitCommit,
  GitCommitFile,
  GitFileStatus,
  GitHead,
  GitRepoStatus
} from '@shared/types/git.types'

/** How many commits the history tab loads at a time. */
export const COMMIT_PAGE_SIZE = 50

/** Which half of the panel the user is looking at. */
export type GitTab = 'changes' | 'history'

/** The file whose diff the panel is showing. */
export interface GitSelection {
  path: string
  staged: boolean
}

export interface GitState {
  /** Mirrors the persisted `gitVisible` panel flag. */

  /** Working tree root, or null before the first successful load. */
  rootPath: string | null
  /** False when the active folder is not inside a git working tree. */
  isRepository: boolean
  head: GitHead | null
  files: GitFileStatus[]
  commits: GitCommit[]
  /** True while more history is available to load. */
  hasMoreCommits: boolean

  activeTab: GitTab
  /** Row highlighted in the file list; its diff is shown in the editor area. */
  selection: GitSelection | null
  /** Commit whose file list is expanded in the history tab. */
  selectedCommitId: string | null
  commitFiles: GitCommitFile[] | null

  loading: boolean
  /** Paths with an in-flight stage/unstage/discard, to disable their row. */
  pendingPaths: string[]
  committing: boolean
  error: string | null

  refresh: (folderPath: string) => Promise<void>
  setActiveTab: (tab: GitTab) => void
  select: (selection: GitSelection | null) => void
  stage: (folderPath: string, filePath: string) => Promise<void>
  unstage: (folderPath: string, filePath: string) => Promise<void>
  discard: (folderPath: string, filePath: string) => Promise<void>
  stageAll: (folderPath: string) => Promise<void>
  unstageAll: (folderPath: string) => Promise<void>
  commit: (folderPath: string, message: string, amend: boolean) => Promise<boolean>
  loadCommits: (folderPath: string, limit?: number) => Promise<void>
  selectCommit: (folderPath: string, commitId: string | null) => Promise<void>
  reset: () => void
}

/** Staged first, then by path — the order the panel renders. */
export function sortGitFiles(files: GitFileStatus[]): GitFileStatus[] {
  return [...files].sort((a, b) => a.path.localeCompare(b.path))
}

export function selectStaged(files: GitFileStatus[]): GitFileStatus[] {
  return sortGitFiles(files.filter((file) => file.staged))
}

export function selectUnstaged(files: GitFileStatus[]): GitFileStatus[] {
  return sortGitFiles(files.filter((file) => !file.staged))
}

/** True when the selection still exists in the refreshed listing. */
function isSelectionLive(files: GitFileStatus[], selection: GitSelection | null): boolean {
  if (!selection) return false
  return files.some(
    (file) => file.path === selection.path && file.staged === selection.staged
  )
}

const INITIAL_STATE = {
  rootPath: null,
  isRepository: false,
  head: null,
  files: [],
  commits: [],
  hasMoreCommits: false,
  activeTab: 'changes' as GitTab,
  selection: null,
  selectedCommitId: null,
  commitFiles: null,
  loading: false,
  pendingPaths: [],
  committing: false,
  error: null
}

/** Visibility lives outside INITIAL_STATE so `reset()` cannot hide the panel. */
export const useGitStore = create<GitState>((set, get) => {
  /**
   * Run a mutation over `paths`, marking those rows pending for its duration and
   * refreshing afterwards so the two lists reflect the new index state.
   */
  async function mutate(
    folderPath: string,
    paths: string[],
    run: () => Promise<{ success: boolean; error?: string }>
  ): Promise<void> {
    if (paths.length === 0) return

    set((state) => ({ pendingPaths: [...state.pendingPaths, ...paths], error: null }))
    try {
      const result = await run()
      if (!result.success) {
        set({ error: result.error ?? 'Git operation failed' })
        return
      }
      await get().refresh(folderPath)
    } finally {
      set((state) => ({
        pendingPaths: state.pendingPaths.filter((path) => !paths.includes(path))
      }))
    }
  }

  /** Paths on one side of the listing, for the stage-all / unstage-all actions. */
  function pathsOnSide(staged: boolean): string[] {
    return get()
      .files.filter((file) => file.staged === staged)
      .map((file) => file.path)
  }

  return {
    ...INITIAL_STATE,


    refresh: async (folderPath: string): Promise<void> => {
      set({ loading: true })
      let result: IpcResult<GitRepoStatus>
      try {
        result = await gitApi.getStatus(folderPath)
      } catch (error) {
        set({
          loading: false,
          error: error instanceof Error ? error.message : 'Failed to read repository'
        })
        return
      }

      if (!result.success) {
        // A folder outside a working tree is a state, not an error to report
        const notARepository = result.code === GitErrorCodes.NOT_A_REPOSITORY
        set({
          ...INITIAL_STATE,
          activeTab: get().activeTab,
          loading: false,
          error: notARepository ? null : result.error
        })
        return
      }

      const { rootPath, head, files } = result.data
      const selection = get().selection
      set({
        rootPath,
        isRepository: true,
        head,
        files,
        loading: false,
        error: null
      })

      // Drop a selection whose file no longer has changes on that side
      if (selection && !isSelectionLive(files, selection)) {
        set({ selection: null })
      }
    },

    setActiveTab: (tab: GitTab): void => {
      set({ activeTab: tab })
    },

    select: (selection: GitSelection | null): void => {
      set({ selection })
    },

    stage: (folderPath: string, filePath: string): Promise<void> =>
      mutate(folderPath, [filePath], () => gitApi.stageFiles(folderPath, [filePath])),

    unstage: (folderPath: string, filePath: string): Promise<void> =>
      mutate(folderPath, [filePath], () => gitApi.unstageFiles(folderPath, [filePath])),

    discard: (folderPath: string, filePath: string): Promise<void> =>
      mutate(folderPath, [filePath], () => gitApi.discardFile(folderPath, filePath)),

    stageAll: (folderPath: string): Promise<void> => {
      const paths = pathsOnSide(false)
      return mutate(folderPath, paths, () => gitApi.stageFiles(folderPath, paths))
    },

    unstageAll: (folderPath: string): Promise<void> => {
      const paths = pathsOnSide(true)
      return mutate(folderPath, paths, () => gitApi.unstageFiles(folderPath, paths))
    },

    /** Resolves true when the commit was created. */
    commit: async (folderPath: string, message: string, amend: boolean): Promise<boolean> => {
      set({ committing: true, error: null })
      try {
        const result = await gitApi.commit(folderPath, message, amend)
        if (!result.success) {
          set({ error: result.error })
          return false
        }
        await get().refresh(folderPath)
        // Keep the history tab honest about the commit that just landed
        if (get().commits.length > 0) {
          await get().loadCommits(folderPath, get().commits.length)
        }
        return true
      } finally {
        set({ committing: false })
      }
    },

    loadCommits: async (folderPath: string, limit = COMMIT_PAGE_SIZE): Promise<void> => {
      set({ loading: true })
      const result = await gitApi.getCommits(folderPath, limit)
      if (!result.success) {
        set({ loading: false, error: result.error })
        return
      }
      set({
        commits: result.data,
        // A full page back means there may be more behind it
        hasMoreCommits: result.data.length >= limit,
        loading: false,
        error: null
      })
    },

    selectCommit: async (folderPath: string, commitId: string | null): Promise<void> => {
      set({ selectedCommitId: commitId, commitFiles: null })
      if (!commitId) return

      const result = await gitApi.getCommitDiff(folderPath, commitId)
      // Ignore a response for a commit the user has already navigated away from
      if (get().selectedCommitId !== commitId) return
      set(
        result.success
          ? { commitFiles: result.data }
          : { commitFiles: [], error: result.error }
      )
    },

    reset: (): void => {
      set({ ...INITIAL_STATE })
    }
  }
})

// Selector hooks
export function useGitStaged(): GitFileStatus[] {
  return useGitStore(useShallow((state) => selectStaged(state.files)))
}

export function useGitUnstaged(): GitFileStatus[] {
  return useGitStore(useShallow((state) => selectUnstaged(state.files)))
}

export function useGitActions(): Pick<
  GitState,
  | 'refresh'
  | 'setActiveTab'
  | 'select'
  | 'stage'
  | 'unstage'
  | 'discard'
  | 'stageAll'
  | 'unstageAll'
  | 'commit'
  | 'loadCommits'
  | 'selectCommit'
  | 'reset'
> {
  return useGitStore(
    useShallow((state) => ({
      refresh: state.refresh,
      setActiveTab: state.setActiveTab,
      select: state.select,
      stage: state.stage,
      unstage: state.unstage,
      discard: state.discard,
      stageAll: state.stageAll,
      unstageAll: state.unstageAll,
      commit: state.commit,
      loadCommits: state.loadCommits,
      selectCommit: state.selectCommit,
      reset: state.reset
    }))
  )
}
