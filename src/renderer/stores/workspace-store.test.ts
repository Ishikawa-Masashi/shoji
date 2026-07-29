import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from './workspace-store'
import type { WorkspaceState } from './workspace-store'
import type { LeafNode, SplitNode } from '@/types/workspace.types'

function createEditorTab(id: string): { type: 'editor'; id: string; filePath: string } {
  return {
    type: 'editor',
    id,
    filePath: id.replace(/^edit-/, '')
  }
}

function getLeavesFromNode(node: WorkspaceState['root']): LeafNode[] {
  if (node.type === 'leaf') return [node]
  return node.children.flatMap(getLeavesFromNode)
}

describe('workspace-store split/move invariants', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    let seq = 0
    vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementation(
      () => `00000000-0000-0000-0000-00000000000${++seq}`
    )
    useWorkspaceStore.setState(() => {
      const root: LeafNode = { type: 'leaf', id: 'pane-root', tabs: [], activeTabId: null }
      return {
        root,
        activePaneId: 'pane-root',
        fullscreenPaneId: null
      }
    })
  })

  it('moves tab to target pane on center drop without creating split', () => {
    const store = useWorkspaceStore.getState()
    const tabA = createEditorTab('edit-/a.ts')
    const tabB = createEditorTab('edit-/b.ts')

    store.addTabToPane('pane-root', tabA)
    store.splitPane('pane-root', 'horizontal', tabB, 'right')

    const rootAfterSplit = useWorkspaceStore.getState().root
    expect(rootAfterSplit.type).toBe('split')

    const split = rootAfterSplit as SplitNode
    const leftPane = split.children[0] as LeafNode
    const rightPane = split.children[1] as LeafNode

    store.moveTabToPane(tabA.id, leftPane.id, rightPane.id)

    const rootAfterMove = useWorkspaceStore.getState().root
    const leaves = getLeavesFromNode(rootAfterMove)
    expect(leaves).toHaveLength(1)
    expect(leaves[0].tabs.map((t) => t.id)).toEqual([tabB.id, tabA.id])
    expect(useWorkspaceStore.getState().activePaneId).toBe(leaves[0].id)
  })

  it('creates new split at left edge and places moved tab in leading pane', () => {
    const store = useWorkspaceStore.getState()
    const tabA = createEditorTab('edit-/a.ts')
    const tabB = createEditorTab('edit-/b.ts')

    store.addTabToPane('pane-root', tabA)
    store.splitPane('pane-root', 'horizontal', tabB, 'right')

    const splitRoot = useWorkspaceStore.getState().root as SplitNode
    const sourcePane = splitRoot.children[0] as LeafNode
    const targetPane = splitRoot.children[1] as LeafNode

    store.moveTabToNewSplit(tabA.id, sourcePane.id, targetPane.id, 'left')

    const rootAfterMove = useWorkspaceStore.getState().root
    expect(rootAfterMove.type).toBe('split')

    const topSplit = rootAfterMove as SplitNode
    expect(topSplit.children).toHaveLength(2)

    const leadingLeaf = topSplit.children[0] as LeafNode
    const trailingLeaf = topSplit.children[1] as LeafNode

    expect(leadingLeaf.tabs.map((t) => t.id)).toEqual([tabA.id])
    expect(trailingLeaf.id).toBe(targetPane.id)

    expect(useWorkspaceStore.getState().activePaneId).toBe(leadingLeaf.id)
  })

  it('prevents duplicate tab IDs in target pane on moveTabToPane', () => {
    const store = useWorkspaceStore.getState()
    const tab = createEditorTab('edit-/dup.ts')

    store.addTabToPane('pane-root', tab)
    store.splitPane('pane-root', 'horizontal', createEditorTab('edit-/right.ts'), 'right')

    const split = useWorkspaceStore.getState().root as SplitNode
    const leftPane = split.children[0] as LeafNode
    const rightPane = split.children[1] as LeafNode

    store.addTabToPane(rightPane.id, tab)
    store.moveTabToPane(tab.id, leftPane.id, rightPane.id)

    const allLeaves = getLeavesFromNode(useWorkspaceStore.getState().root)
    const updatedRight = allLeaves.find((leaf) => leaf.id === rightPane.id)
    expect(updatedRight).toBeTruthy()
    expect(updatedRight!.tabs.filter((t) => t.id === tab.id)).toHaveLength(1)
  })

  it('collapses empty source pane and reassigns active pane to valid leaf', () => {
    const store = useWorkspaceStore.getState()

    const tabA = createEditorTab('edit-/a.ts')
    const tabB = createEditorTab('edit-/b.ts')

    store.addTabToPane('pane-root', tabA)
    store.splitPane('pane-root', 'horizontal', tabB, 'right')

    const split = useWorkspaceStore.getState().root as SplitNode
    const leftPane = split.children[0] as LeafNode
    const rightPane = split.children[1] as LeafNode

    store.moveTabToPane(tabA.id, leftPane.id, rightPane.id)

    const rootAfter = useWorkspaceStore.getState().root
    const leaves = getLeavesFromNode(rootAfter)
    expect(leaves).toHaveLength(1)
    expect(useWorkspaceStore.getState().activePaneId).toBe(leaves[0].id)
  })

  it('places new file split pane according to requested edge position', () => {
    const store = useWorkspaceStore.getState()
    const tab = createEditorTab('edit-/new-file.ts')

    store.splitPane('pane-root', 'vertical', tab, 'top')

    const root = useWorkspaceStore.getState().root
    expect(root.type).toBe('split')

    const split = root as SplitNode
    expect(split.direction).toBe('vertical')
    expect(split.children[0].type).toBe('leaf')
    expect((split.children[0] as LeafNode).tabs[0]?.id).toBe(tab.id)
    expect(useWorkspaceStore.getState().activePaneId).toBe((split.children[0] as LeafNode).id)
  })

  it('addDiffTab replaces the preview tab instead of stacking one per file', () => {
    const store = useWorkspaceStore.getState()

    store.addDiffTab('/repo', 'src/a.ts', false, { preview: true })
    store.addDiffTab('/repo', 'src/b.ts', false, { preview: true })

    const pane = useWorkspaceStore.getState().root as LeafNode
    expect(pane.tabs).toHaveLength(1)
    expect(pane.tabs[0]).toMatchObject({ filePath: 'src/b.ts', preview: true })
    expect(pane.activeTabId).toBe('diff-working-src/b.ts')
  })

  it('addDiffTab keeps the preview slot in place among other tabs', () => {
    const store = useWorkspaceStore.getState()
    const editorTab = createEditorTab('edit-/a.ts')

    store.addDiffTab('/repo', 'src/a.ts', false, { preview: true })
    store.addTabToPane('pane-root', editorTab)
    store.addDiffTab('/repo', 'src/b.ts', false, { preview: true })

    const pane = useWorkspaceStore.getState().root as LeafNode
    // The preview keeps its original position rather than jumping to the end
    expect(pane.tabs.map((tab) => tab.id)).toEqual(['diff-working-src/b.ts', editorTab.id])
  })

  it('addDiffTab pins a preview tab when opened again without preview', () => {
    const store = useWorkspaceStore.getState()

    store.addDiffTab('/repo', 'src/a.ts', false, { preview: true })
    store.addDiffTab('/repo', 'src/a.ts', false)

    const pane = useWorkspaceStore.getState().root as LeafNode
    expect(pane.tabs).toHaveLength(1)
    expect(pane.tabs[0]).toMatchObject({ preview: false })

    // A pinned tab is no longer a replaceable slot
    store.addDiffTab('/repo', 'src/b.ts', false, { preview: true })
    expect((useWorkspaceStore.getState().root as LeafNode).tabs).toHaveLength(2)
  })

  it('addDiffTab opens a diff and focuses it when reopened', () => {
    const store = useWorkspaceStore.getState()
    const editorTab = createEditorTab('edit-/a.ts')

    store.addTabToPane('pane-root', editorTab)
    store.addDiffTab('/repo', 'src/a.ts', false)

    const pane = useWorkspaceStore.getState().root as LeafNode
    expect(pane.tabs).toEqual([
      editorTab,
      {
        type: 'diff',
        id: 'diff-working-src/a.ts',
        repoPath: '/repo',
        filePath: 'src/a.ts',
        staged: false,
        preview: false
      }
    ])
    expect(pane.activeTabId).toBe('diff-working-src/a.ts')

    // Reopening the same diff must not duplicate the tab
    store.setActiveTab('pane-root', editorTab.id)
    store.addDiffTab('/repo', 'src/a.ts', false)

    const reopened = useWorkspaceStore.getState().root as LeafNode
    expect(reopened.tabs).toHaveLength(2)
    expect(reopened.activeTabId).toBe('diff-working-src/a.ts')
  })

  it('addDiffTab keeps staged and unstaged diffs of a file apart', () => {
    const store = useWorkspaceStore.getState()

    store.addDiffTab('/repo', 'src/a.ts', false)
    store.addDiffTab('/repo', 'src/a.ts', true)

    const pane = useWorkspaceStore.getState().root as LeafNode
    expect(pane.tabs.map((tab) => tab.id)).toEqual([
      'diff-working-src/a.ts',
      'diff-staged-src/a.ts'
    ])
  })

  it('toggles fullscreen state for a valid leaf pane and restores on second toggle', () => {
    const store = useWorkspaceStore.getState()
    const tabA = createEditorTab('edit-/a.ts')
    const tabB = createEditorTab('edit-/b.ts')

    store.addTabToPane('pane-root', tabA)
    store.splitPane('pane-root', 'horizontal', tabB, 'right')

    const split = useWorkspaceStore.getState().root as SplitNode
    const rightPane = split.children[1] as LeafNode

    store.togglePaneFullscreen(rightPane.id)
    expect(useWorkspaceStore.getState().fullscreenPaneId).toBe(rightPane.id)
    expect(useWorkspaceStore.getState().activePaneId).toBe(rightPane.id)

    store.togglePaneFullscreen(rightPane.id)
    expect(useWorkspaceStore.getState().fullscreenPaneId).toBeNull()
    expect((useWorkspaceStore.getState().root as SplitNode).children).toHaveLength(2)
  })

  it('clears fullscreen state when the fullscreened pane is collapsed away', () => {
    const store = useWorkspaceStore.getState()
    const tabA = createEditorTab('edit-/a.ts')
    const tabB = createEditorTab('edit-/b.ts')

    store.addTabToPane('pane-root', tabA)
    store.splitPane('pane-root', 'horizontal', tabB, 'right')

    const split = useWorkspaceStore.getState().root as SplitNode
    const leftPane = split.children[0] as LeafNode
    const rightPane = split.children[1] as LeafNode

    store.togglePaneFullscreen(rightPane.id)
    store.moveTabToPane(tabB.id, rightPane.id, leftPane.id)

    expect(useWorkspaceStore.getState().fullscreenPaneId).toBeNull()
    expect(getLeavesFromNode(useWorkspaceStore.getState().root)).toHaveLength(1)
  })

  it('clears stale fullscreen state during reset and invalid workspace loads', () => {
    const store = useWorkspaceStore.getState()
    const tabA = createEditorTab('edit-/a.ts')
    const tabB = createEditorTab('edit-/b.ts')

    store.addTabToPane('pane-root', tabA)
    store.splitPane('pane-root', 'horizontal', tabB, 'right')

    const split = useWorkspaceStore.getState().root as SplitNode
    const rightPane = split.children[1] as LeafNode
    store.togglePaneFullscreen(rightPane.id)

    store.loadProjectWorkspace({ type: 'leaf', id: 'replacement-pane', tabs: [], activeTabId: null })
    expect(useWorkspaceStore.getState().fullscreenPaneId).toBeNull()

    // After loading a single-pane workspace, fullscreen is a no-op
    store.togglePaneFullscreen('replacement-pane')
    expect(useWorkspaceStore.getState().fullscreenPaneId).toBeNull()

    store.resetLayout()
    expect(useWorkspaceStore.getState().fullscreenPaneId).toBeNull()
  })

  it('guards togglePaneFullscreen to no-op when only one leaf pane exists', () => {
    const store = useWorkspaceStore.getState()
    const paneId = useWorkspaceStore.getState().activePaneId

    store.togglePaneFullscreen(paneId)
    expect(useWorkspaceStore.getState().fullscreenPaneId).toBeNull()
  })

  it('redirects setActivePane to the fullscreen pane during fullscreen', () => {
    const store = useWorkspaceStore.getState()
    const tabA = createEditorTab('edit-/a.ts')
    const tabB = createEditorTab('edit-/b.ts')

    store.addTabToPane('pane-root', tabA)
    store.splitPane('pane-root', 'horizontal', tabB, 'right')

    const split = useWorkspaceStore.getState().root as SplitNode
    const leftPane = split.children[0] as LeafNode
    const rightPane = split.children[1] as LeafNode

    store.togglePaneFullscreen(leftPane.id)
    store.setActivePane(rightPane.id)
    expect(useWorkspaceStore.getState().activePaneId).toBe(leftPane.id)
  })

  it('redirects setActiveTab to the fullscreen pane during fullscreen', () => {
    const store = useWorkspaceStore.getState()
    const tabA = createEditorTab('edit-/a.ts')
    const tabB = createEditorTab('edit-/b.ts')

    store.addTabToPane('pane-root', tabA)
    store.splitPane('pane-root', 'horizontal', tabB, 'right')

    const split = useWorkspaceStore.getState().root as SplitNode
    const leftPane = split.children[0] as LeafNode
    const rightPane = split.children[1] as LeafNode

    store.togglePaneFullscreen(leftPane.id)
    store.setActiveTab(rightPane.id, tabB.id)
    expect(useWorkspaceStore.getState().activePaneId).toBe(leftPane.id)
  })

  it('allows setActivePane/setActiveTab to work normally when fullscreen is not active', () => {
    const store = useWorkspaceStore.getState()
    const tabA = createEditorTab('edit-/a.ts')
    const tabB = createEditorTab('edit-/b.ts')

    store.addTabToPane('pane-root', tabA)
    store.splitPane('pane-root', 'horizontal', tabB, 'right')

    const split = useWorkspaceStore.getState().root as SplitNode
    const rightPane = split.children[1] as LeafNode

    store.setActivePane(rightPane.id)
    expect(useWorkspaceStore.getState().activePaneId).toBe(rightPane.id)
  })
})
