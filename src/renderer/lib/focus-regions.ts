/**
 * A navigable area of the workspace shell.
 *
 * Registration lives in a module-level map rather than a store because the only
 * thing that reads it is the keystroke handler, which reads it once per press.
 * Putting it in a store would re-render every subscriber each time a pane or
 * sidebar mounted, for no gain.
 */
export interface FocusRegion {
  id: string
  element: HTMLElement
  /** Give this region keyboard focus. Returns false when nothing took it. */
  focus: () => boolean
}

export const ACTIVITY_BAR_REGION_ID = 'activityBar'
/**
 * The sidebar column is two regions, not one: the folder switcher at the top
 * and the tool view below it. They are separate because moving between them is
 * a move a user makes — picking a folder, then working in the explorer — and a
 * single sidebar region left that pair reachable only by Tab or the mouse.
 *
 * They must stay siblings rather than nesting inside a region for the column as
 * a whole: `moveFocus` resolves the origin by asking which region contains the
 * focused element, and an enclosing region would answer for both.
 */
export const SIDEBAR_FOLDERS_REGION_ID = 'sidebarFolders'
export const SIDEBAR_VIEW_REGION_ID = 'sidebarView'
export const TERMINAL_DOCK_REGION_ID = 'terminalDock'
export const RIGHT_SIDEBAR_REGION_ID = 'rightSidebar'

/** Every leaf pane registers separately, so pane-to-pane moves use the same search. */
export function paneRegionId(paneId: string): string {
  return `pane:${paneId}`
}

const regions = new Map<string, FocusRegion>()

export function registerFocusRegion(region: FocusRegion): () => void {
  regions.set(region.id, region)
  return () => {
    // React can mount a replacement before the outgoing ref callback runs, so
    // only remove the entry if it is still the one this call registered.
    if (regions.get(region.id) === region) regions.delete(region.id)
  }
}

export function listFocusRegions(): FocusRegion[] {
  return [...regions.values()]
}

/** Test-only: drop every registration so cases do not leak into each other. */
export function clearFocusRegions(): void {
  regions.clear()
}
