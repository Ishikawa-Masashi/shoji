import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import '@/i18n'
import type { GitFileVersions } from '@shared/types/git.types'

const { mockGetFileVersions, mockUseMergeView } = vi.hoisted(() => ({
  mockGetFileVersions: vi.fn(),
  mockUseMergeView: vi.fn()
}))

vi.mock('@/lib/api', () => ({ gitApi: { getFileVersions: mockGetFileVersions } }))

// CodeMirror needs a real layout engine; the hook is exercised in the app, so
// here it is replaced to assert what the panel feeds it.
vi.mock('@/hooks/use-merge-view', () => ({ useMergeView: mockUseMergeView }))

import { GitDiffPanel } from './GitDiffPanel'

const versions: GitFileVersions = {
  original: 'one\n',
  modified: 'two\n',
  binary: false
}

function renderPanel(staged = false): void {
  render(
    <GitDiffPanel
      repoPath="/repo"
      filePath="src/a.ts"
      staged={staged}
      isVisible
    />
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
  mockGetFileVersions.mockResolvedValue({ success: true, data: versions })
})

describe('GitDiffPanel', () => {
  it('loads both sides for the requested file', async () => {
    renderPanel()

    await waitFor(() => {
      expect(mockGetFileVersions).toHaveBeenCalledWith('/repo', 'src/a.ts', false)
    })
  })

  it('feeds the loaded versions to the merge view, split by default', async () => {
    renderPanel()

    await waitFor(() => {
      expect(mockUseMergeView).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({
          original: 'one\n',
          modified: 'two\n',
          language: 'typescript',
          layout: 'split',
          enabled: true
        })
      )
    })
  })

  it('keeps the merge view disabled until the versions arrive', () => {
    renderPanel()

    expect(mockUseMergeView).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false })
    )
  })

  it('restores the persisted layout preference', async () => {
    window.localStorage.setItem('termul:git-diff-layout', 'unified')

    renderPanel()

    await waitFor(() => {
      expect(mockUseMergeView).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ layout: 'unified' })
      )
    })
  })

  it('names the comparison being shown', async () => {
    renderPanel(true)

    expect(await screen.findByText('HEAD → Index')).toBeInTheDocument()
  })

  it('reports a binary file instead of an empty diff', async () => {
    mockGetFileVersions.mockResolvedValue({
      success: true,
      data: { original: '', modified: '', binary: true }
    })

    renderPanel()

    expect(await screen.findByText('Binary file — no diff to show')).toBeInTheDocument()
    expect(mockUseMergeView).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ enabled: false })
    )
  })

  it('surfaces a load failure', async () => {
    mockGetFileVersions.mockResolvedValue({
      success: false,
      error: 'object not found',
      code: 'GIT_DIFF_FAILED'
    })

    renderPanel()

    expect(await screen.findByText('object not found')).toBeInTheDocument()
  })
})
