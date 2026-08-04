import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { GitCommit, GitFileStatus, GitRepoStatus } from '@shared/types/git.types'

const { mockGitApi } = vi.hoisted(() => ({
  mockGitApi: {
    isRepository: vi.fn(),
    getStatus: vi.fn(),
    stageFiles: vi.fn(),
    unstageFiles: vi.fn(),
    discardFile: vi.fn(),
    commit: vi.fn(),
    getCommits: vi.fn(),
    getCommitDiff: vi.fn()
  }
}))

vi.mock('@/lib/api', () => ({ gitApi: mockGitApi }))

import { GitErrorCodes } from '@shared/types/git.types'
import {
  selectStaged,
  selectUnstaged,
  useGitStore
} from './git-store'

const FOLDER = '/folders/a'

const files: GitFileStatus[] = [
  { path: 'src/b.ts', status: 'modified', staged: false },
  { path: 'src/a.ts', status: 'added', staged: true },
  { path: 'README.md', status: 'modified', staged: false }
]

function repoStatus(overrides: Partial<GitRepoStatus> = {}): GitRepoStatus {
  return {
    rootPath: '/folders/a',
    head: { branch: 'main', detached: false, upstream: null, ahead: 0, behind: 0 },
    files,
    ...overrides
  }
}

function commit(id: string, parents: string[] = []): GitCommit {
  return {
    id,
    message: `commit ${id}`,
    author: 'Test',
    email: 'test@example.com',
    timestamp: '1700000000',
    parents,
    branches: [],
    tags: [],
    lane: 0,
    lines: []
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  useGitStore.getState().reset()

  mockGitApi.getStatus.mockResolvedValue({ success: true, data: repoStatus() })
  mockGitApi.stageFiles.mockResolvedValue({ success: true, data: undefined })
  mockGitApi.unstageFiles.mockResolvedValue({ success: true, data: undefined })
  mockGitApi.discardFile.mockResolvedValue({ success: true, data: undefined })
  mockGitApi.commit.mockResolvedValue({ success: true, data: 'abc123' })
  mockGitApi.getCommits.mockResolvedValue({ success: true, data: [commit('a')] })
  mockGitApi.getCommitDiff.mockResolvedValue({ success: true, data: [] })
})

describe('selectors', () => {
  it('splits and sorts the two lists by path', () => {
    expect(selectStaged(files).map((file) => file.path)).toEqual(['src/a.ts'])
    expect(selectUnstaged(files).map((file) => file.path)).toEqual([
      'README.md',
      'src/b.ts'
    ])
  })
})

describe('git-store', () => {
  describe('refresh', () => {
    it('loads head and files', async () => {
      await useGitStore.getState().refresh(FOLDER)

      const state = useGitStore.getState()
      expect(state.isRepository).toBe(true)
      expect(state.rootPath).toBe('/folders/a')
      expect(state.head?.branch).toBe('main')
      expect(state.files).toHaveLength(3)
      expect(state.loading).toBe(false)
      expect(state.error).toBeNull()
    })

    it('treats a non-repository as a state, not an error', async () => {
      mockGitApi.getStatus.mockResolvedValue({
        success: false,
        error: 'could not find repository',
        code: GitErrorCodes.NOT_A_REPOSITORY
      })

      await useGitStore.getState().refresh(FOLDER)

      const state = useGitStore.getState()
      expect(state.isRepository).toBe(false)
      expect(state.error).toBeNull()
      expect(state.files).toEqual([])
    })

    it('surfaces a real git failure', async () => {
      mockGitApi.getStatus.mockResolvedValue({
        success: false,
        error: 'index is locked',
        code: 'GIT_STATUS_FAILED'
      })

      await useGitStore.getState().refresh(FOLDER)

      expect(useGitStore.getState().error).toBe('index is locked')
    })

    it('drops a selection whose file no longer has changes', async () => {
      await useGitStore.getState().refresh(FOLDER)
      useGitStore.getState().select({ path: 'src/b.ts', staged: false })

      mockGitApi.getStatus.mockResolvedValue({ success: true, data: repoStatus({ files: [] }) })
      await useGitStore.getState().refresh(FOLDER)

      expect(useGitStore.getState().selection).toBeNull()
    })
  })

  describe('select', () => {
    it('records the highlighted row', () => {
      useGitStore.getState().select({ path: 'src/b.ts', staged: false })

      expect(useGitStore.getState().selection).toEqual({ path: 'src/b.ts', staged: false })
    })

    it('clears the highlight', () => {
      useGitStore.getState().select({ path: 'src/b.ts', staged: false })

      useGitStore.getState().select(null)

      expect(useGitStore.getState().selection).toBeNull()
    })
  })

  describe('staging', () => {
    it('stages a file and refreshes', async () => {
      await useGitStore.getState().stage(FOLDER, 'src/b.ts')

      expect(mockGitApi.stageFiles).toHaveBeenCalledWith(FOLDER, ['src/b.ts'])
      expect(mockGitApi.getStatus).toHaveBeenCalled()
      expect(useGitStore.getState().pendingPaths).toEqual([])
    })

    it('records the failure and skips the refresh when staging fails', async () => {
      mockGitApi.stageFiles.mockResolvedValue({
        success: false,
        error: 'permission denied',
        code: GitErrorCodes.STAGE_FAILED
      })

      await useGitStore.getState().stage(FOLDER, 'src/b.ts')

      expect(useGitStore.getState().error).toBe('permission denied')
      expect(mockGitApi.getStatus).not.toHaveBeenCalled()
      expect(useGitStore.getState().pendingPaths).toEqual([])
    })

    it('stageAll stages every unstaged file in one call', async () => {
      await useGitStore.getState().refresh(FOLDER)
      mockGitApi.getStatus.mockClear()

      await useGitStore.getState().stageAll(FOLDER)

      // One IPC round trip, so the index is written once for the whole batch
      expect(mockGitApi.stageFiles).toHaveBeenCalledTimes(1)
      expect(mockGitApi.stageFiles).toHaveBeenCalledWith(FOLDER, ['src/b.ts', 'README.md'])
    })

    it('unstageAll unstages every staged file in one call', async () => {
      await useGitStore.getState().refresh(FOLDER)

      await useGitStore.getState().unstageAll(FOLDER)

      expect(mockGitApi.unstageFiles).toHaveBeenCalledTimes(1)
      expect(mockGitApi.unstageFiles).toHaveBeenCalledWith(FOLDER, ['src/a.ts'])
    })

    it('skips the round trip when there is nothing on that side', async () => {
      mockGitApi.getStatus.mockResolvedValue({ success: true, data: repoStatus({ files: [] }) })
      await useGitStore.getState().refresh(FOLDER)

      await useGitStore.getState().stageAll(FOLDER)

      expect(mockGitApi.stageFiles).not.toHaveBeenCalled()
    })
  })

  describe('commit', () => {
    it('commits and refreshes on success', async () => {
      const didCommit = await useGitStore.getState().commit(FOLDER, 'a message', false)

      expect(didCommit).toBe(true)
      expect(mockGitApi.commit).toHaveBeenCalledWith(FOLDER, 'a message', false)
      expect(mockGitApi.getStatus).toHaveBeenCalled()
      expect(useGitStore.getState().committing).toBe(false)
    })

    it('reports a failure without refreshing', async () => {
      mockGitApi.commit.mockResolvedValue({
        success: false,
        error: 'user.email is not set',
        code: 'GIT_COMMIT_FAILED'
      })

      const didCommit = await useGitStore.getState().commit(FOLDER, 'a message', false)

      expect(didCommit).toBe(false)
      expect(useGitStore.getState().error).toBe('user.email is not set')
      expect(mockGitApi.getStatus).not.toHaveBeenCalled()
      expect(useGitStore.getState().committing).toBe(false)
    })

    it('reloads the already-loaded history so the new commit shows up', async () => {
      await useGitStore.getState().loadCommits(FOLDER, 50)
      mockGitApi.getCommits.mockClear()

      await useGitStore.getState().commit(FOLDER, 'a message', false)

      expect(mockGitApi.getCommits).toHaveBeenCalledWith(FOLDER, 1)
    })
  })

  describe('history', () => {
    it('flags more history when a full page comes back', async () => {
      mockGitApi.getCommits.mockResolvedValue({
        success: true,
        data: Array.from({ length: 50 }, (_, i) => commit(String(i)))
      })

      await useGitStore.getState().loadCommits(FOLDER, 50)

      expect(useGitStore.getState().commits).toHaveLength(50)
      expect(useGitStore.getState().hasMoreCommits).toBe(true)
    })

    it('stops offering more once a partial page comes back', async () => {
      await useGitStore.getState().loadCommits(FOLDER, 50)

      expect(useGitStore.getState().hasMoreCommits).toBe(false)
    })

    it('loads the files of a selected commit', async () => {
      mockGitApi.getCommitDiff.mockResolvedValue({
        success: true,
        data: [
          {
            path: 'a.ts',
            oldPath: null,
            status: 'modified',
            additions: 2,
            deletions: 1,
            lines: []
          }
        ]
      })

      await useGitStore.getState().selectCommit(FOLDER, 'abc')

      expect(useGitStore.getState().selectedCommitId).toBe('abc')
      expect(useGitStore.getState().commitFiles).toHaveLength(1)
    })

    it('ignores commit files that arrive after the selection moved on', async () => {
      let resolveFirst: ((value: unknown) => void) | undefined
      mockGitApi.getCommitDiff.mockImplementationOnce(
        () => new Promise((resolve) => (resolveFirst = resolve))
      )

      const first = useGitStore.getState().selectCommit(FOLDER, 'abc')
      await useGitStore.getState().selectCommit(FOLDER, null)
      resolveFirst?.({ success: true, data: [{ path: 'stale.ts' }] })
      await first

      expect(useGitStore.getState().commitFiles).toBeNull()
    })
  })

  describe('reset', () => {
    it('clears repository state', async () => {
      await useGitStore.getState().refresh(FOLDER)

      useGitStore.getState().reset()

      expect(useGitStore.getState().files).toEqual([])
      expect(useGitStore.getState().isRepository).toBe(false)
    })
  })
})
