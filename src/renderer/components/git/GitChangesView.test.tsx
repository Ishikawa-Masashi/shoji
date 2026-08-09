import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, screen } from '@testing-library/react'
import '@/i18n'
import { focusFirstTarget } from '@/lib/focus-navigation'
import type { GitFileStatus } from '@shared/types/git.types'

const { mockAddDiffTab } = vi.hoisted(() => ({ mockAddDiffTab: vi.fn() }))

vi.mock('@/stores/workspace-store', () => ({
  useWorkspaceStore: { getState: () => ({ addDiffTab: mockAddDiffTab }) }
}))

import { GitChangesView } from './GitChangesView'
import { useGitStore } from '@/stores/git-store'

// Two files per section so an ordering bug that only shakes out mid-list (not
// merely a rotation of a single-item section) shows up as a test failure.
const files: GitFileStatus[] = [
  { path: 'a.ts', status: 'modified', staged: true },
  { path: 'b.ts', status: 'modified', staged: true },
  { path: 'c.ts', status: 'modified', staged: false },
  { path: 'd.ts', status: 'modified', staged: false }
]

function renderView(): HTMLElement {
  const { getByTestId } = render(<GitChangesView folderPath="/repo" />)
  return getByTestId('git-changes-list')
}

beforeEach(() => {
  vi.clearAllMocks()
  useGitStore.setState({ files, selection: null, pendingPaths: [], committing: false })
})

describe('GitChangesView keyboard navigation', () => {
  it('selects the first file when ArrowDown is pressed with nothing selected', () => {
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(useGitStore.getState().selection).toEqual({ path: 'a.ts', staged: true })
  })

  it('walks from staged into unstaged, matching the rendered order', () => {
    useGitStore.setState({ selection: { path: 'b.ts', staged: true } })
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(useGitStore.getState().selection).toEqual({ path: 'c.ts', staged: false })
  })

  it('wraps around at the end of the list', () => {
    useGitStore.setState({ selection: { path: 'd.ts', staged: false } })
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(useGitStore.getState().selection).toEqual({ path: 'a.ts', staged: true })
  })

  it('walks the full list in order with repeated ArrowDown, both sections expanded, then wraps', () => {
    const list = renderView()
    const selections: Array<{ path: string; staged: boolean } | null> = []

    for (let i = 0; i < 5; i++) {
      fireEvent.keyDown(list, { key: 'ArrowDown' })
      selections.push(useGitStore.getState().selection)
    }

    // Exact sequence, not just start/end — a reorder that only affects the
    // middle of the list (e.g. section order flipped) fails this even when
    // wrap-at-the-ends style assertions would not.
    expect(selections).toEqual([
      { path: 'a.ts', staged: true },
      { path: 'b.ts', staged: true },
      { path: 'c.ts', staged: false },
      { path: 'd.ts', staged: false },
      { path: 'a.ts', staged: true }
    ])
  })

  it('previews the diff while arrowing, so the editor follows the selection', () => {
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(mockAddDiffTab).toHaveBeenCalledWith('/repo', 'a.ts', true, { preview: true })
  })

  it('pins the diff with Enter', () => {
    useGitStore.setState({ selection: { path: 'c.ts', staged: false } })
    const list = renderView()
    fireEvent.keyDown(list, { key: 'Enter' })

    expect(mockAddDiffTab).toHaveBeenCalledWith('/repo', 'c.ts', false)
  })

  it('does nothing when there are no changes', () => {
    useGitStore.setState({ files: [] })
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(useGitStore.getState().selection).toBeNull()
  })

  it('with the staged section collapsed, ArrowUp from the first unstaged file wraps to the last unstaged file, never into the collapsed staged section', () => {
    useGitStore.setState({ selection: { path: 'c.ts', staged: false } })
    const list = renderView()

    // Collapse through the UI, the way a user would, rather than reaching
    // into component internals.
    fireEvent.click(screen.getByText('Staged'))
    fireEvent.keyDown(list, { key: 'ArrowUp' })

    expect(useGitStore.getState().selection).toEqual({ path: 'd.ts', staged: false })
  })

  it('with the staged section collapsed and nothing selected, ArrowDown selects the first unstaged file', () => {
    const list = renderView()

    fireEvent.click(screen.getByText('Staged'))
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(useGitStore.getState().selection).toEqual({ path: 'c.ts', staged: false })
  })
})

describe('GitChangesView focus region marker', () => {
  it('marks the changed-files list as the sidebar region focus target', () => {
    // `container` is testing-library's own wrapper div, standing in for
    // SidebarShell's wrapper — the real sidebar region calls focusFirstTarget
    // on that ancestor, with the changed-files list as a descendant carrying
    // the marker, not the element focusFirstTarget is invoked on directly.
    const { container } = render(<GitChangesView folderPath="/repo" />)
    const list = screen.getByTestId('git-changes-list')

    expect(document.activeElement).not.toBe(list)

    const landed = focusFirstTarget(container)

    expect(landed).toBe(true)
    expect(document.activeElement).toBe(list)
  })
})
