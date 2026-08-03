import { create } from 'zustand'
import { useShallow } from 'zustand/shallow'
import type {
  PaneNode,
  LeafNode,
  SplitNode,
  PaneDirection,
  DropPosition
} from '@/types/workspace.types'

/**
 * Terminals are hosted exclusively by the bottom terminal panel, so panes only
 * ever carry editor, browser and diff tabs.
 *
 * `preview` marks a tab a single click opened provisionally. A preview tab
 * occupies one slot per pane: the next single-clicked tab replaces it in place
 * instead of stacking up, and it is pinned (preview cleared) once the user
 * commits to it by double-clicking, dragging or editing it. Modelled on VS
 * Code's preview editors.
 */
export type WorkspaceTab =
  | { type: 'editor'; id: string; filePath: string; preview: boolean }
  | { type: 'browser'; id: string; browserTabId: string }
  | {
      /**
       * The dual-pane filer. It lives here rather than in the sidebar because
       * it wants the width of a main surface — side-by-side panes in a sidebar
       * squeezed the editor and the terminal out of usable space.
       */
      type: 'filer'
      id: string
      /** One filer instance per project; the project id doubles as the filer id. */
      filerId: string
    }
  | {
      /** An agent chat. One transcript per tab, keyed by the tab's own id. */
      type: 'agent'
      id: string
      sessionId: string
    }
  | {
      /** A git diff opened from the source-control sidebar. */
      type: 'diff'
      id: string
      /** Any path inside the working tree. */
      repoPath: string
      /** Repository-relative path being compared. */
      filePath: string
      /** HEAD→index when true, index→working tree otherwise. */
      staged: boolean
      preview: boolean
    }

/** The tab kinds that take part in a pane's preview slot. */
type PreviewableTab = Extract<WorkspaceTab, { preview: boolean }>

// --- Tree helper functions ---

export function findPaneById(root: PaneNode, id: string): PaneNode | null {
  if (root.id === id) return root
  if (root.type === 'split') {
    for (const child of root.children) {
      const found = findPaneById(child, id)
      if (found) return found
    }
  }
  return null
}

export function findParentSplit(root: PaneNode, childId: string): SplitNode | null {
  if (root.type === 'split') {
    for (const child of root.children) {
      if (child.id === childId) return root
      const found = findParentSplit(child, childId)
      if (found) return found
    }
  }
  return null
}

export function getAllLeafPanes(root: PaneNode): LeafNode[] {
  if (root.type === 'leaf') return [root]
  return root.children.flatMap(getAllLeafPanes)
}

export function findPaneContainingTab(root: PaneNode, tabId: string): LeafNode | null {
  if (root.type === 'leaf') {
    return root.tabs.some((t) => t.id === tabId) ? root : null
  }
  for (const child of root.children) {
    const found = findPaneContainingTab(child, tabId)
    if (found) return found
  }
  return null
}

function generateId(): string {
  return crypto.randomUUID()
}

function createLeaf(tabs: WorkspaceTab[] = [], activeTabId: string | null = null): LeafNode {
  return { type: 'leaf', id: generateId(), tabs, activeTabId }
}

// Deep-clone + replace a node by id within the tree
function replaceNode(root: PaneNode, targetId: string, replacement: PaneNode): PaneNode {
  if (root.id === targetId) return replacement
  if (root.type === 'split') {
    return {
      ...root,
      children: root.children.map((child) => replaceNode(child, targetId, replacement))
    }
  }
  return root
}

// Remove a node by id and return the updated tree (or null if the root was removed)
function removeNode(root: PaneNode, targetId: string): PaneNode | null {
  if (root.id === targetId) return null
  if (root.type === 'split') {
    const newChildren: (PaneNode | null)[] = root.children.map((child) =>
      removeNode(child, targetId)
    )
    // Track which indices survived (non-null results)
    const survivingEntries: { node: PaneNode; originalIndex: number }[] = []
    for (let i = 0; i < newChildren.length; i++) {
      if (newChildren[i] !== null) {
        survivingEntries.push({ node: newChildren[i]!, originalIndex: i })
      }
    }
    if (survivingEntries.length === 0) return null
    if (survivingEntries.length === 1) return survivingEntries[0].node
    // Redistribute sizes proportionally based on surviving indices
    const survivingSizes = survivingEntries.map((e) => root.sizes[e.originalIndex])
    const survivingTotal = survivingSizes.reduce((a, b) => a + b, 0)
    const totalOriginal = root.sizes.reduce((a, b) => a + b, 0)
    const normalizedSizes = survivingSizes.map((s) => (s / survivingTotal) * totalOriginal)
    return {
      ...root,
      children: survivingEntries.map((e) => e.node),
      sizes: normalizedSizes
    }
  }
  return root
}

// Update a leaf node within the tree
function updateLeaf(
  root: PaneNode,
  leafId: string,
  updater: (leaf: LeafNode) => LeafNode
): PaneNode {
  if (root.type === 'leaf' && root.id === leafId) {
    return updater(root)
  }
  if (root.type === 'split') {
    return {
      ...root,
      children: root.children.map((child) => updateLeaf(child, leafId, updater))
    }
  }
  return root
}

// --- Store ---

export interface WorkspaceState {
  root: PaneNode
  activePaneId: string
  fullscreenPaneId: string | null

  // Pane tree actions
  splitPane: (
    paneId: string,
    direction: PaneDirection,
    newTab: WorkspaceTab,
    position?: Exclude<DropPosition, 'center'>
  ) => void
  addTabToPane: (paneId: string, tab: WorkspaceTab) => void
  moveTabToPane: (tabId: string, sourcePaneId: string, targetPaneId: string) => void
  moveTabToNewSplit: (
    tabId: string,
    sourcePaneId: string,
    targetPaneId: string,
    position: DropPosition
  ) => void
  closeTab: (paneId: string, tabId: string) => WorkspaceTab | null
  setActiveTab: (paneId: string, tabId: string) => void
  setActivePane: (paneId: string) => void
  togglePaneFullscreen: (paneId: string) => void
  clearFullscreenPane: () => void
  updatePaneSizes: (splitId: string, sizes: number[]) => void
  collapsePane: (paneId: string) => void
  reorderTabsInPane: (paneId: string, orderedIds: string[]) => void

  // Legacy compat helpers — derived from tree
  getActiveTab: () => WorkspaceTab | undefined
  getActivePaneLeaf: () => LeafNode | null
  clearEditorTabs: () => void
  resetLayout: () => void
  loadProjectWorkspace: (root: PaneNode, activePaneId?: string | null) => void
  syncEditorTabs: (filePaths: string[], activeTabId?: string | null) => void

  // New tab helpers
  addEditorTab: (filePath: string, options?: OpenTabOptions) => void
  addDiffTab: (
    repoPath: string,
    filePath: string,
    staged: boolean,
    options?: OpenTabOptions
  ) => void
  /** Clear a tab's preview flag, so nothing replaces it any more. */
  pinTab: (tabId: string) => void
  addBrowserTab: (browserTabId: string, targetPaneId?: string) => void
  /** Open (or focus) the project's dual-pane filer as a workspace tab. */
  addFilerTab: (filerId: string, targetPaneId?: string) => void
  /** Open a new agent chat. Unlike the filer, several can coexist. */
  addAgentTab: (targetPaneId?: string) => void
  removeTab: (tabId: string) => void
  getNextTabId: (direction: 1 | -1) => string | null
}

export interface OpenTabOptions {
  /** Open provisionally, replacing the pane's existing preview tab. */
  preview?: boolean
  targetPaneId?: string
}

function makeBrowserTabId(browserTabId: string): string {
  return 'browser-' + browserTabId
}

export function filerTabId(filerId: string): string {
  return `filer-${filerId}`
}

export function agentTabId(sessionId: string): string {
  return `agent-${sessionId}`
}

function editorTabId(filePath: string): string {
  return 'edit-' + filePath
}

/** A tab that the next single-click open is allowed to replace. */
function isPreviewTab(tab: WorkspaceTab): tab is PreviewableTab {
  return 'preview' in tab && tab.preview
}

/**
 * Clear the preview flag on every tab carrying this id, returning the tree
 * unchanged when none was in preview. Editor tab ids repeat across panes — the
 * same file can sit in two splits — so pinning has to reach all of them.
 */
function pinTabEverywhere(root: PaneNode, tabId: string): PaneNode {
  if (root.type === 'leaf') {
    if (!root.tabs.some((tab) => tab.id === tabId && isPreviewTab(tab))) return root
    return {
      ...root,
      tabs: root.tabs.map((tab) =>
        tab.id === tabId && isPreviewTab(tab) ? { ...tab, preview: false } : tab
      )
    }
  }
  const children = root.children.map((child) => pinTabEverywhere(child, tabId))
  return children.every((child, index) => child === root.children[index])
    ? root
    : { ...root, children }
}

/** Staged and unstaged diffs of the same file are separate tabs. */
function makeDiffTabId(filePath: string, staged: boolean): string {
  return `diff-${staged ? 'staged' : 'working'}-${filePath}`
}

function resolveFullscreenPaneId(root: PaneNode, fullscreenPaneId: string | null): string | null {
  if (!fullscreenPaneId) return null
  const pane = findPaneById(root, fullscreenPaneId)
  return pane && pane.type === 'leaf' ? fullscreenPaneId : null
}

function resolveActivePaneId(
  fullscreenPaneId: string | null,
  requestedPaneId: string
): string {
  return fullscreenPaneId && fullscreenPaneId !== requestedPaneId
    ? fullscreenPaneId
    : requestedPaneId
}

function normalizePaneTree(root: PaneNode): PaneNode {
  const collapse = (node: PaneNode): PaneNode | null => {
    if (node.type === 'leaf') {
      return node
    }

    // Track original indices to correctly map sizes after filtering
    const survivingEntries = node.children
      .map((child, originalIndex) => ({
        child: collapse(child),
        originalIndex
      }))
      .filter((entry): entry is { child: PaneNode; originalIndex: number } => entry.child !== null)

    if (survivingEntries.length === 0) {
      return null
    }

    if (survivingEntries.length === 1) {
      return survivingEntries[0].child
    }

    const originalSizes = node.sizes
    const validSizes = survivingEntries.map((entry) => {
      const raw = originalSizes[entry.originalIndex]
      return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 1
    })

    const total = validSizes.reduce((sum, size) => sum + size, 0)
    const normalizedSizes = validSizes.map((size) => (size / total) * 100)

    return {
      ...node,
      children: survivingEntries.map((entry) => entry.child),
      sizes: normalizedSizes
    }
  }

  return collapse(root) ?? createLeaf()
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => {
  const initialLeaf = createLeaf()

  /**
   * Open a tab that takes part in the pane's preview slot.
   *
   * Already open: focus it, and pin it when this open was not a preview.
   * Otherwise a preview takes over the pane's existing preview slot — in place,
   * so the tab does not jump — while a pinned open appends as usual.
   */
  function openPreviewable(tab: WorkspaceTab, paneId: string, openIn: LeafNode | null): void {
    const preview = isPreviewTab(tab)

    if (openIn) {
      // Opening an already-visible tab without preview is the commit gesture
      if (!preview) get().pinTab(tab.id)
      // Re-previewing the tab that is already active only needs the pane
      // focused. Skipping setActiveTab keeps the pane tree's identity, which
      // matters because a double click arrives as click, click, dblclick.
      if (openIn.activeTabId === tab.id) get().setActivePane(openIn.id)
      else get().setActiveTab(openIn.id, tab.id)
      return
    }

    const { root, fullscreenPaneId } = get()
    const pane = findPaneById(root, paneId)
    const replaceIndex =
      preview && pane?.type === 'leaf' ? pane.tabs.findIndex(isPreviewTab) : -1

    if (replaceIndex < 0) {
      get().addTabToPane(paneId, tab)
      return
    }

    set({
      root: updateLeaf(root, paneId, (leaf) => ({
        ...leaf,
        tabs: leaf.tabs.map((existing, index) => (index === replaceIndex ? tab : existing)),
        activeTabId: tab.id
      })),
      activePaneId: resolveActivePaneId(fullscreenPaneId, paneId)
    })
  }

  /**
   * Open a tab that exists at most once in the whole workspace. Unlike an
   * editor, these surfaces are not per-file — reopening one focuses the tab
   * wherever it already sits instead of making a second copy.
   */
  function openSingletonTab(tab: WorkspaceTab, targetPaneId?: string): void {
    const { root, activePaneId, fullscreenPaneId } = get()
    const existing = findPaneContainingTab(root, tab.id)

    if (existing) {
      set({
        root: updateLeaf(root, existing.id, (leaf) => ({ ...leaf, activeTabId: tab.id })),
        activePaneId: resolveActivePaneId(fullscreenPaneId, existing.id)
      })
      return
    }

    get().addTabToPane(targetPaneId ?? activePaneId, tab)
  }

  return {
    root: initialLeaf,
    activePaneId: initialLeaf.id,
    fullscreenPaneId: null,

    splitPane: (
      paneId: string,
      direction: PaneDirection,
      newTab: WorkspaceTab,
      position: Exclude<DropPosition, 'center'> = 'right'
    ): void => {
      const { root } = get()
      const target = findPaneById(root, paneId)
      if (!target || target.type !== 'leaf') return

      const newLeaf = createLeaf([newTab], newTab.id)
      const isLeading = position === 'left' || position === 'top'
      const split: SplitNode = {
        type: 'split',
        id: generateId(),
        direction,
        children: isLeading ? [newLeaf, target] : [target, newLeaf],
        sizes: [50, 50]
      }

      const newRoot = replaceNode(root, paneId, split)
      set({ root: newRoot, activePaneId: newLeaf.id, fullscreenPaneId: null })
    },

    addTabToPane: (paneId: string, tab: WorkspaceTab): void => {
      const { root } = get()
      const pane = findPaneById(root, paneId)
      if (!pane || pane.type !== 'leaf') return

      // Prevent duplicate in same pane
      if (pane.tabs.some((t) => t.id === tab.id)) {
        set({ root: updateLeaf(root, paneId, (l) => ({ ...l, activeTabId: tab.id })) })
        return
      }

      const newRoot = updateLeaf(root, paneId, (leaf) => ({
        ...leaf,
        tabs: [...leaf.tabs, tab],
        activeTabId: tab.id
      }))
      set((state) => ({
        root: newRoot,
        activePaneId: resolveActivePaneId(state.fullscreenPaneId, paneId)
      }))
    },

    moveTabToPane: (tabId: string, sourcePaneId: string, targetPaneId: string): void => {
      if (sourcePaneId === targetPaneId) return
      const { root } = get()

      const sourcePane = findPaneById(root, sourcePaneId)
      if (!sourcePane || sourcePane.type !== 'leaf') return

      const found = sourcePane.tabs.find((t) => t.id === tabId)
      if (!found) return
      // Dragging a tab into another pane commits to it. Without this the target
      // could end up holding two tabs contending for its single preview slot,
      // and only the first would ever be replaced again.
      const tab = isPreviewTab(found) ? { ...found, preview: false } : found

      // Remove from source
      let newRoot = updateLeaf(root, sourcePaneId, (leaf) => {
        const newTabs = leaf.tabs.filter((t) => t.id !== tabId)
        const newActive = leaf.activeTabId === tabId
          ? (newTabs.length > 0 ? newTabs[Math.min(leaf.tabs.indexOf(found), newTabs.length - 1)].id : null)
          : leaf.activeTabId
        return { ...leaf, tabs: newTabs, activeTabId: newActive }
      })

      // Add to target
      newRoot = updateLeaf(newRoot, targetPaneId, (leaf) => {
        if (leaf.tabs.some((t) => t.id === tabId)) {
          return { ...leaf, activeTabId: tabId }
        }
        return { ...leaf, tabs: [...leaf.tabs, tab], activeTabId: tabId }
      })

      // Collapse empty source pane
      const updatedSource = findPaneById(newRoot, sourcePaneId)
      if (updatedSource && updatedSource.type === 'leaf' && updatedSource.tabs.length === 0) {
        newRoot = removeNode(newRoot, sourcePaneId) ?? createLeaf()
      }

      set((state) => ({
        root: newRoot,
        activePaneId: targetPaneId,
        fullscreenPaneId: resolveFullscreenPaneId(newRoot, state.fullscreenPaneId)
      }))
    },

    moveTabToNewSplit: (
      tabId: string,
      sourcePaneId: string,
      targetPaneId: string,
      position: DropPosition
    ): void => {
      if (position === 'center') {
        get().moveTabToPane(tabId, sourcePaneId, targetPaneId)
        return
      }

      const { root } = get()
      const sourcePane = findPaneById(root, sourcePaneId)
      if (!sourcePane || sourcePane.type !== 'leaf') return

      const tab = sourcePane.tabs.find((t) => t.id === tabId)
      if (!tab) return

      // Remove tab from source
      let newRoot = updateLeaf(root, sourcePaneId, (leaf) => {
        const newTabs = leaf.tabs.filter((t) => t.id !== tabId)
        const idx = leaf.tabs.indexOf(tab)
        const newActive = leaf.activeTabId === tabId
          ? (newTabs.length > 0 ? newTabs[Math.min(idx, newTabs.length - 1)].id : null)
          : leaf.activeTabId
        return { ...leaf, tabs: newTabs, activeTabId: newActive }
      })

      // Collapse empty source pane
      const updatedSource = findPaneById(newRoot, sourcePaneId)
      if (updatedSource && updatedSource.type === 'leaf' && updatedSource.tabs.length === 0) {
        newRoot = removeNode(newRoot, sourcePaneId) ?? createLeaf()
      }

      // Split at target
      const target = findPaneById(newRoot, targetPaneId)
      if (!target || target.type !== 'leaf') {
        // If target was the same pane that got removed, just create a single leaf
        const newLeaf = createLeaf([tab], tab.id)
        set({ root: newLeaf, activePaneId: newLeaf.id, fullscreenPaneId: null })
        return
      }

      const direction: PaneDirection =
        position === 'left' || position === 'right' ? 'horizontal' : 'vertical'
      const newLeaf = createLeaf([tab], tab.id)
      const children =
        position === 'left' || position === 'top'
          ? [newLeaf, target]
          : [target, newLeaf]

      const split: SplitNode = {
        type: 'split',
        id: generateId(),
        direction,
        children,
        sizes: [50, 50]
      }

      newRoot = replaceNode(newRoot, targetPaneId, split)
      set((state) => ({
        root: newRoot,
        activePaneId: newLeaf.id,
        fullscreenPaneId: resolveFullscreenPaneId(newRoot, state.fullscreenPaneId)
      }))
    },

    closeTab: (paneId: string, tabId: string): WorkspaceTab | null => {
      const { root, activePaneId } = get()
      let removedTab: WorkspaceTab | null = null

      let newRoot = updateLeaf(root, paneId, (leaf) => {
        const idx = leaf.tabs.findIndex((t) => t.id === tabId)
        if (idx === -1) return leaf
        removedTab = leaf.tabs[idx]
        const newTabs = leaf.tabs.filter((t) => t.id !== tabId)
        let newActive = leaf.activeTabId
        if (leaf.activeTabId === tabId) {
          if (newTabs.length > 0) {
            const newIdx = Math.min(idx, newTabs.length - 1)
            newActive = newTabs[newIdx].id
          } else {
            newActive = null
          }
        }
        return { ...leaf, tabs: newTabs, activeTabId: newActive }
      })

      if (!removedTab) {
        return null
      }

      // If pane is now empty and not the only pane, collapse it
      const pane = findPaneById(newRoot, paneId)
      if (pane && pane.type === 'leaf' && pane.tabs.length === 0) {
        const leaves = getAllLeafPanes(newRoot)
        if (leaves.length > 1) {
          // Find sibling to focus
          const parent = findParentSplit(newRoot, paneId)
          let newActivePaneId = activePaneId
          if (parent) {
            const siblingIdx = parent.children.findIndex((c) => c.id !== paneId)
            if (siblingIdx >= 0) {
              const sibling = parent.children[siblingIdx]
              const siblingLeaves = getAllLeafPanes(sibling)
              newActivePaneId = siblingLeaves.length > 0 ? siblingLeaves[0].id : activePaneId
            }
          }
          newRoot = removeNode(newRoot, paneId) ?? createLeaf()
          set((state) => ({
            root: newRoot,
            activePaneId: newActivePaneId,
            fullscreenPaneId: resolveFullscreenPaneId(newRoot, state.fullscreenPaneId)
          }))
          return removedTab
        }
      }

      set({ root: newRoot })
      return removedTab
    },

    setActiveTab: (paneId: string, tabId: string): void => {
      const { root, fullscreenPaneId } = get()
      const newRoot = updateLeaf(root, paneId, (leaf) => ({
        ...leaf,
        activeTabId: tabId
      }))
      set({
        root: newRoot,
        activePaneId: resolveActivePaneId(fullscreenPaneId, paneId)
      })
    },

    setActivePane: (paneId: string): void => {
      const { fullscreenPaneId } = get()
      set({ activePaneId: resolveActivePaneId(fullscreenPaneId, paneId) })
    },

    togglePaneFullscreen: (paneId: string): void => {
      const { root, fullscreenPaneId } = get()
      const pane = findPaneById(root, paneId)
      if (!pane || pane.type !== 'leaf') return

      // If only one leaf pane exists, toggling fullscreen is a no-op
      if (getAllLeafPanes(root).length <= 1 && fullscreenPaneId !== paneId) return

      set({
        activePaneId: paneId,
        fullscreenPaneId: fullscreenPaneId === paneId ? null : paneId
      })
    },

    clearFullscreenPane: (): void => {
      set({ fullscreenPaneId: null })
    },

    updatePaneSizes: (splitId: string, sizes: number[]): void => {
      const { root } = get()
      const node = findPaneById(root, splitId)
      if (!node || node.type !== 'split') return

      // Skip update if sizes haven't changed to avoid re-render loops
      if (
        node.sizes.length === sizes.length &&
        node.sizes.every((s, i) => Math.abs(s - sizes[i]) < 0.01)
      ) {
        return
      }

      const updatedSplit: SplitNode = { ...node, sizes }
      const newRoot = replaceNode(root, splitId, updatedSplit)
      set({ root: newRoot })
    },

    collapsePane: (paneId: string): void => {
      const { root, activePaneId } = get()
      const leaves = getAllLeafPanes(root)
      if (leaves.length <= 1) return

      const parent = findParentSplit(root, paneId)
      let newActivePaneId = activePaneId
      if (parent) {
        const siblingIdx = parent.children.findIndex((c) => c.id !== paneId)
        if (siblingIdx >= 0) {
          const sibling = parent.children[siblingIdx]
          const siblingLeaves = getAllLeafPanes(sibling)
          if (siblingLeaves.length > 0) {
            newActivePaneId = siblingLeaves[0].id
          }
        }
      }

      const newRoot = removeNode(root, paneId) ?? createLeaf()
      set((state) => ({
        root: newRoot,
        activePaneId: newActivePaneId,
        fullscreenPaneId: resolveFullscreenPaneId(newRoot, state.fullscreenPaneId)
      }))
    },

    reorderTabsInPane: (paneId: string, orderedIds: string[]): void => {
      const { root } = get()
      const newRoot = updateLeaf(root, paneId, (leaf) => {
        const tabMap = new Map<string, WorkspaceTab>()
        leaf.tabs.forEach((t) => tabMap.set(t.id, t))

        const orderedSet = new Set(orderedIds)
        const reordered = orderedIds
          .map((id) => tabMap.get(id))
          .filter((t): t is WorkspaceTab => t !== undefined)

        const missing = leaf.tabs.filter((t) => !orderedSet.has(t.id))
        return { ...leaf, tabs: [...reordered, ...missing] }
      })
      set({ root: newRoot })
    },

    // Legacy compat

    getActiveTab: (): WorkspaceTab | undefined => {
      const { root, activePaneId } = get()
      const pane = findPaneById(root, activePaneId)
      if (!pane || pane.type !== 'leaf') return undefined
      return pane.tabs.find((t) => t.id === pane.activeTabId)
    },

    getActivePaneLeaf: (): LeafNode | null => {
      const { root, activePaneId } = get()
      const pane = findPaneById(root, activePaneId)
      if (!pane || pane.type !== 'leaf') return null
      return pane
    },

    addEditorTab: (filePath: string, options?: OpenTabOptions): void => {
      const id = editorTabId(filePath)
      const paneId = options?.targetPaneId ?? get().activePaneId
      // Scoped to the target pane, so the same file can sit in two split panes
      const pane = findPaneById(get().root, paneId)
      const openIn = pane?.type === 'leaf' && pane.tabs.some((tab) => tab.id === id) ? pane : null

      openPreviewable(
        { type: 'editor', id, filePath, preview: options?.preview ?? false },
        paneId,
        openIn
      )
    },

    addDiffTab: (
      repoPath: string,
      filePath: string,
      staged: boolean,
      options?: OpenTabOptions
    ): void => {
      const id = makeDiffTabId(filePath, staged)
      // A diff of a given file is the same tab wherever it already sits
      const openIn = findPaneContainingTab(get().root, id)

      openPreviewable(
        { type: 'diff', id, repoPath, filePath, staged, preview: options?.preview ?? false },
        options?.targetPaneId ?? get().activePaneId,
        openIn
      )
    },

    pinTab: (tabId: string): void => {
      const { root } = get()
      const pinned = pinTabEverywhere(root, tabId)
      if (pinned !== root) set({ root: pinned })
    },

    addBrowserTab: (browserTabId: string, targetPaneId?: string): void => {
      const id = makeBrowserTabId(browserTabId)
      openSingletonTab({ type: 'browser', id, browserTabId }, targetPaneId)
    },

    addFilerTab: (filerId: string, targetPaneId?: string): void => {
      const id = filerTabId(filerId)
      openSingletonTab({ type: 'filer', id, filerId }, targetPaneId)
    },

    addAgentTab: (targetPaneId?: string): void => {
      // Each chat is its own conversation, so unlike the filer these stack.
      const sessionId = generateId()
      get().addTabToPane(targetPaneId ?? get().activePaneId, {
        type: 'agent',
        id: agentTabId(sessionId),
        sessionId
      })
    },

    removeTab: (tabId: string): void => {
      const { root } = get()
      const pane = findPaneContainingTab(root, tabId)
      if (pane) {
        void get().closeTab(pane.id, tabId)
      }
    },

    clearEditorTabs: (): void => {
      const { root } = get()
      const allLeaves = getAllLeafPanes(root)
      let newRoot = root

      for (const leaf of allLeaves) {
        const hasEditors = leaf.tabs.some((t) => t.type === 'editor')
        if (hasEditors) {
          newRoot = updateLeaf(newRoot, leaf.id, (l) => {
            const newTabs = l.tabs.filter((t) => t.type !== 'editor')
            let newActive = l.activeTabId
            if (newActive && !newTabs.some((t) => t.id === newActive)) {
              newActive = newTabs.length > 0 ? newTabs[newTabs.length - 1].id : null
            }
            return { ...l, tabs: newTabs, activeTabId: newActive }
          })
        }
      }

      set({ root: newRoot })
    },

    resetLayout: (): void => {
      const leaf = createLeaf()
      set({ root: leaf, activePaneId: leaf.id, fullscreenPaneId: null })
    },

    loadProjectWorkspace: (root: PaneNode, activePaneId?: string | null): void => {
      const normalizedRoot = normalizePaneTree(root)
      const leaves = getAllLeafPanes(normalizedRoot)
      const resolvedActivePaneId =
        activePaneId && leaves.some((leaf) => leaf.id === activePaneId)
          ? activePaneId
          : leaves[0]?.id ?? normalizedRoot.id

      set((state) => ({
        root: normalizedRoot,
        activePaneId: resolvedActivePaneId,
        fullscreenPaneId: resolveFullscreenPaneId(normalizedRoot, state.fullscreenPaneId)
      }))
    },

    syncEditorTabs: (filePaths: string[], restoredActiveTabId?: string | null): void => {
      const { root, activePaneId } = get()
      // For backward compat: put all editor tabs in the active pane
      // First remove all editor tabs from all panes
      let newRoot = root
      const allLeaves = getAllLeafPanes(root)
      for (const leaf of allLeaves) {
        const hasEditors = leaf.tabs.some((t) => t.type === 'editor')
        if (hasEditors) {
          newRoot = updateLeaf(newRoot, leaf.id, (l) => ({
            ...l,
            tabs: l.tabs.filter((t) => t.type !== 'editor'),
            activeTabId: l.activeTabId && l.tabs.find((t) => t.id === l.activeTabId)?.type === 'editor'
              ? null
              : l.activeTabId
          }))
        }
      }

      // Add editor tabs to active pane
      const editorTabs: WorkspaceTab[] = filePaths.map((fp) => ({
        type: 'editor' as const,
        id: editorTabId(fp),
        filePath: fp,
        preview: false
      }))

      newRoot = updateLeaf(newRoot, activePaneId, (leaf) => {
        const existingNonEditorTabs = leaf.tabs.filter((t) => t.type !== 'editor')
        const dedupedEditorTabs = editorTabs.filter(
          (editorTab, index, arr) => arr.findIndex((t) => t.id === editorTab.id) === index
        )
        const newTabs = [...existingNonEditorTabs, ...dedupedEditorTabs]
        let newActive = restoredActiveTabId ?? null
        if (!newActive || !newTabs.some((t) => t.id === newActive)) {
          newActive = newTabs.length > 0 ? newTabs[newTabs.length - 1].id : null
        }
        return { ...leaf, tabs: newTabs, activeTabId: newActive }
      })

      const normalizedRoot = normalizePaneTree(newRoot)
      set((state) => ({
        root: normalizedRoot,
        fullscreenPaneId: resolveFullscreenPaneId(normalizedRoot, state.fullscreenPaneId)
      }))
    },

    getNextTabId: (direction: 1 | -1): string | null => {
      const { root, activePaneId } = get()
      const pane = findPaneById(root, activePaneId)
      if (!pane || pane.type !== 'leaf' || pane.tabs.length === 0) return null
      if (!pane.activeTabId) return pane.tabs[0].id

      const currentIndex = pane.tabs.findIndex((t) => t.id === pane.activeTabId)
      if (currentIndex === -1) return pane.tabs[0].id

      const nextIndex = (currentIndex + direction + pane.tabs.length) % pane.tabs.length
      return pane.tabs[nextIndex].id
    }
  }
})

// Selector hooks
export function useWorkspaceTabs(): WorkspaceTab[] {
  // Returns tabs of the active pane
  return useWorkspaceStore(
    useShallow((state) => {
      const pane = findPaneById(state.root, state.activePaneId)
      if (!pane || pane.type !== 'leaf') return []
      return pane.tabs
    })
  )
}

export function useActiveTab(): WorkspaceTab | undefined {
  return useWorkspaceStore((state) => {
    const pane = findPaneById(state.root, state.activePaneId)
    if (!pane || pane.type !== 'leaf') return undefined
    return pane.tabs.find((t) => t.id === pane.activeTabId)
  })
}

export function useActiveTabId(): string | null {
  return useWorkspaceStore((state) => {
    const pane = findPaneById(state.root, state.activePaneId)
    if (!pane || pane.type !== 'leaf') return null
    return pane.activeTabId
  })
}

export function useActivePaneId(): string {
  return useWorkspaceStore((state) => state.activePaneId)
}

export function useFullscreenPaneId(): string | null {
  return useWorkspaceStore((state) => state.fullscreenPaneId)
}

export function useLeafCount(): number {
	return useWorkspaceStore((state) => getAllLeafPanes(state.root).length)
}

export function usePaneRoot(): PaneNode {
  return useWorkspaceStore((state) => state.root)
}

export function useWorkspaceActions(): Pick<
  WorkspaceState,
  | 'addEditorTab'
  | 'addDiffTab'
  | 'pinTab'
  | 'addBrowserTab'
  | 'removeTab'
  | 'setActiveTab'
  | 'reorderTabsInPane'
  | 'clearEditorTabs'
  | 'syncEditorTabs'
  | 'getNextTabId'
  | 'splitPane'
  | 'addTabToPane'
  | 'moveTabToPane'
  | 'moveTabToNewSplit'
  | 'closeTab'
  | 'setActivePane'
  | 'togglePaneFullscreen'
  | 'clearFullscreenPane'
  | 'collapsePane'
  | 'updatePaneSizes'
> {
  return useWorkspaceStore(
    useShallow((state) => ({
      addEditorTab: state.addEditorTab,
      addDiffTab: state.addDiffTab,
      pinTab: state.pinTab,
      addBrowserTab: state.addBrowserTab,
      removeTab: state.removeTab,
      setActiveTab: state.setActiveTab,
      reorderTabsInPane: state.reorderTabsInPane,
      clearEditorTabs: state.clearEditorTabs,
      syncEditorTabs: state.syncEditorTabs,
      getNextTabId: state.getNextTabId,
      splitPane: state.splitPane,
      addTabToPane: state.addTabToPane,
      moveTabToPane: state.moveTabToPane,
      moveTabToNewSplit: state.moveTabToNewSplit,
      closeTab: state.closeTab,
      setActivePane: state.setActivePane,
      togglePaneFullscreen: state.togglePaneFullscreen,
      clearFullscreenPane: state.clearFullscreenPane,
      collapsePane: state.collapsePane,
      updatePaneSizes: state.updatePaneSizes
    }))
  )
}

export { editorTabId, makeBrowserTabId as browserTabId, makeDiffTabId as diffTabId }

// Derive the active editor from the pane tree (source of truth)
export function getActiveFilePathFromTree(state: WorkspaceState): string | null {
  const pane = findPaneById(state.root, state.activePaneId)
  if (!pane || pane.type !== 'leaf') return null
  const activeTab = pane.tabs.find((t) => t.id === pane.activeTabId)
  if (activeTab?.type === 'editor') return activeTab.filePath
  return null
}
