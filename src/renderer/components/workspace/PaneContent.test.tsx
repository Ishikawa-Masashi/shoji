import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, waitFor } from '@testing-library/react'
import { PaneDndProvider } from '@/hooks/use-pane-dnd'
import { useWorkspaceStore, getAllLeafPanes } from '@/stores/workspace-store'
import { focusFirstTarget } from '@/lib/focus-navigation'
import { PaneContent } from './PaneContent'

// A stand-in for the real (Monaco-backed) EditorPanel, differentiated per file
// so a test can tell which tab's target actually received focus. Mirrors how
// WorkspaceLayout.test.tsx mocks FileExplorer to keep heavy leaf surfaces out
// of a test that is really about the wrapper around them.
vi.mock('@/components/editor/EditorPanel', () => ({
  EditorPanel: ({ filePath }: { filePath: string }) => (
    <input data-focus-target data-testid={`editor-target-${filePath}`} />
  )
}))

describe('PaneContent active-surface marker', () => {
  beforeEach(() => {
    useWorkspaceStore.getState().resetLayout()
  })

  afterEach(() => {
    cleanup()
  })

  it('lets focusFirstTarget land on the active tab, not a kept-mounted hidden one', async () => {
    // Both tabs stay mounted (hidden one keeps its editor state alive), so the
    // pane's DOM holds two focus targets — only the marker on the active tab's
    // wrapper tells focusFirstTarget which one is actually showing.
    useWorkspaceStore.getState().addEditorTab('/repo/hidden.ts')
    useWorkspaceStore.getState().addEditorTab('/repo/visible.ts')

    const pane = getAllLeafPanes(useWorkspaceStore.getState().root)[0]
    expect(pane.tabs.map((t) => t.id)).toHaveLength(2)
    expect(pane.activeTabId).toBe(pane.tabs[1].id) // visible.ts, added last

    const { container } = render(
      <PaneDndProvider>
        <PaneContent pane={pane} />
      </PaneDndProvider>
    )

    await waitFor(() => {
      expect(container.querySelectorAll('[data-focus-target]')).toHaveLength(2)
    })

    const paneRoot = container.firstElementChild as HTMLElement
    expect(paneRoot).toBeTruthy()

    const landed = focusFirstTarget(paneRoot)

    expect(landed).toBe(true)
    expect((document.activeElement as HTMLElement | null)?.dataset.testid).toBe(
      'editor-target-/repo/visible.ts'
    )
  })
})
