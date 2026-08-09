import { findNeighbor } from './spatial-navigation'
import type { NavDirection, NavRect } from './spatial-navigation'
import { listFocusRegions, paneRegionId } from './focus-regions'
import { useWorkspaceStore } from '@/stores/workspace-store'

function toNavRect(element: HTMLElement): NavRect {
  const rect = element.getBoundingClientRect()
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
}

/**
 * Where focus goes once a region is chosen.
 *
 * The surfaces that own keyboard handling keep the element that actually
 * receives keystrokes buried in their own DOM — Monaco's hidden textarea,
 * xterm's helper textarea. Focusing the wrapper would leave every subsequent
 * key going nowhere, so a region hands focus to the first of these it holds.
 * `data-focus-target` is the explicit opt-in for components that would rather
 * name their own element than be matched by a library-specific selector.
 *
 * The container fallback only succeeds if the container is itself focusable —
 * `.focus()` is a no-op on an element with no tabIndex. Regions that rely on the
 * fallback must set `tabIndex={-1}` on the element they register.
 */
const FOCUS_TARGET_SELECTORS = [
  '[data-focus-target]',
  // Monaco has two input implementations. Since 0.52 the `editContext` option
  // defaults to on, so wherever the EditContext API exists — WebKit included —
  // the editor renders `div.native-edit-context` and no `textarea.inputarea` is
  // in the DOM at all. Matching only the textarea meant every move into an
  // editor pane silently landed on the pane wrapper instead of the editor.
  '.monaco-editor .native-edit-context',
  '.monaco-editor textarea.inputarea',
  '.bn-editor [contenteditable="true"]',
  '.xterm-helper-textarea'
]

export function focusFirstTarget(container: HTMLElement): boolean {
  // Panes and the dock keep every surface mounted while hidden, so a PTY is
  // never torn down and no scrollback is lost. That means the container also
  // holds the editors and terminals of the tabs that are *not* showing, and a
  // plain search would hand focus to whichever happens to come first in the
  // DOM. Narrowing to the surface marked active is what keeps the caret from
  // landing in an invisible terminal.
  const scope = container.querySelector<HTMLElement>('[data-active-surface]') ?? container

  for (const selector of FOCUS_TARGET_SELECTORS) {
    const target = scope.querySelector<HTMLElement>(selector)
    if (target) {
      target.focus()
      return document.activeElement === target
    }
  }
  container.focus()
  return document.activeElement === container
}

/**
 * Move keyboard focus to the region adjacent to the focused one.
 *
 * Rects are read at the moment of the keystroke rather than cached, so a
 * resized sidebar or a freshly split pane needs no invalidation step.
 */
export function moveFocus(direction: NavDirection): boolean {
  const regions = listFocusRegions()
  if (regions.length === 0) return false

  const active = document.activeElement
  const origin =
    (active instanceof Node
      ? regions.find((region) => region.element.contains(active))
      : undefined) ??
    // Focus can sit on nothing at all (document.body after a modal closes).
    // Starting from the active pane matches where the user was last working.
    regions.find(
      (region) => region.id === paneRegionId(useWorkspaceStore.getState().activePaneId)
    )

  if (!origin) return false

  const targetId = findNeighbor(
    toNavRect(origin.element),
    regions
      .filter((region) => region.id !== origin.id)
      .map((region) => ({ id: region.id, rect: toNavRect(region.element) })),
    direction
  )
  if (!targetId) return false

  const target = regions.find((region) => region.id === targetId)
  return target ? target.focus() : false
}
