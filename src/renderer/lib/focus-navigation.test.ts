import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { registerFocusRegion, clearFocusRegions } from './focus-regions'
import { moveFocus, focusFirstTarget } from './focus-navigation'

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** A focusable div pinned to a fixed screen box, since jsdom lays nothing out. */
function placeRegion(id: string, box: Box): HTMLElement {
  const element = document.createElement('div')
  element.tabIndex = -1
  element.dataset.regionId = id
  element.getBoundingClientRect = (): DOMRect =>
    ({
      ...box,
      x: box.left,
      y: box.top,
      width: box.right - box.left,
      height: box.bottom - box.top,
      toJSON: () => box
    }) as DOMRect
  document.body.appendChild(element)
  registerFocusRegion({ id, element, focus: () => focusFirstTarget(element) })
  return element
}

beforeEach(() => {
  clearFocusRegions()
  document.body.innerHTML = ''
})

afterEach(() => {
  clearFocusRegions()
  document.body.innerHTML = ''
})

describe('focusFirstTarget', () => {
  it('focuses an inner element marked as the focus target', () => {
    const container = document.createElement('div')
    container.tabIndex = -1
    const input = document.createElement('textarea')
    input.setAttribute('data-focus-target', '')
    container.appendChild(input)
    document.body.appendChild(container)

    expect(focusFirstTarget(container)).toBe(true)
    expect(document.activeElement).toBe(input)
  })

  it('focuses Monaco through its EditContext element, not just the legacy textarea', () => {
    // Monaco 0.52+ defaults `editContext` on, so where the EditContext API
    // exists it renders div.native-edit-context and no textarea.inputarea. A
    // selector list that knew only the textarea landed every move into an
    // editor pane on the pane wrapper, leaving the editor unfocused.
    const container = document.createElement('div')
    container.tabIndex = -1
    const editor = document.createElement('div')
    editor.className = 'monaco-editor'
    const editContext = document.createElement('div')
    editContext.className = 'native-edit-context'
    editContext.tabIndex = 0
    editor.appendChild(editContext)
    container.appendChild(editor)
    document.body.appendChild(container)

    expect(focusFirstTarget(container)).toBe(true)
    expect(document.activeElement).toBe(editContext)
  })

  it('falls back to the container when it holds no target', () => {
    const container = document.createElement('div')
    container.tabIndex = -1
    document.body.appendChild(container)

    expect(focusFirstTarget(container)).toBe(true)
    expect(document.activeElement).toBe(container)
  })

  it('ignores hidden surfaces and focuses the one marked active', () => {
    // A dock with two terminals: the inactive one stays mounted so its PTY and
    // scrollback survive, and it comes first in the DOM.
    const container = document.createElement('div')
    container.tabIndex = -1
    container.innerHTML = `
      <div><textarea class="xterm-helper-textarea" id="hidden"></textarea></div>
      <div data-active-surface><textarea class="xterm-helper-textarea" id="showing"></textarea></div>
    `
    document.body.appendChild(container)

    expect(focusFirstTarget(container)).toBe(true)
    expect((document.activeElement as HTMLElement).id).toBe('showing')
  })
})

describe('moveFocus', () => {
  it('moves right into the neighbouring region', () => {
    const sidebar = placeRegion('sidebar', { left: 0, top: 0, right: 200, bottom: 600 })
    const pane = placeRegion('pane:a', { left: 200, top: 0, right: 900, bottom: 400 })
    sidebar.focus()

    expect(moveFocus('right')).toBe(true)
    expect(document.activeElement).toBe(pane)
  })

  it('moves down from a pane into the dock', () => {
    const pane = placeRegion('pane:a', { left: 200, top: 0, right: 900, bottom: 400 })
    const dock = placeRegion('terminalDock', { left: 200, top: 400, right: 900, bottom: 600 })
    pane.focus()

    expect(moveFocus('down')).toBe(true)
    expect(document.activeElement).toBe(dock)
  })

  it('moves between the folder switcher and the tool view stacked in the sidebar', () => {
    // The two share a column, so the move between them is vertical and both are
    // the same horizontal neighbour of everything to their right. Registering
    // them as siblings is what makes this pair reachable at all.
    const folders = placeRegion('sidebarFolders', { left: 0, top: 0, right: 200, bottom: 160 })
    const view = placeRegion('sidebarView', { left: 0, top: 160, right: 200, bottom: 600 })
    folders.focus()

    expect(moveFocus('down')).toBe(true)
    expect(document.activeElement).toBe(view)

    expect(moveFocus('up')).toBe(true)
    expect(document.activeElement).toBe(folders)
  })

  it('does nothing when the region in that direction is not registered', () => {
    const pane = placeRegion('pane:a', { left: 200, top: 0, right: 900, bottom: 400 })
    pane.focus()

    expect(moveFocus('down')).toBe(false)
    expect(document.activeElement).toBe(pane)
  })

  it('crosses the gap left by an unregistered region', () => {
    const activityBar = placeRegion('activityBar', { left: 0, top: 0, right: 44, bottom: 600 })
    const pane = placeRegion('pane:a', { left: 200, top: 0, right: 900, bottom: 400 })
    // The sidebar between them is absent from the registry because a collapsed region never registers, so the search simply does not see it.
    pane.focus()

    expect(moveFocus('left')).toBe(true)
    expect(document.activeElement).toBe(activityBar)
  })

  it('returns false when nothing is registered', () => {
    expect(moveFocus('left')).toBe(false)
  })

  it('does not pick the focused region as its own neighbour when it is collapsed', () => {
    // A region can be mounted with a zero extent — a dock collapsed to no height,
    // a pane mid-transition. findNeighbor's gap test does not exclude such an
    // origin from its own candidate list, so moveFocus must filter it out by id.
    // Without that filter this lands back on `collapsed` instead of the sidebar.
    const sidebar = placeRegion('z-sidebar', { left: 0, top: 0, right: 200, bottom: 600 })
    const collapsed = placeRegion('a-dock', { left: 200, top: 300, right: 200, bottom: 300 })
    collapsed.focus()

    expect(moveFocus('left')).toBe(true)
    expect(document.activeElement).toBe(sidebar)
  })
})
