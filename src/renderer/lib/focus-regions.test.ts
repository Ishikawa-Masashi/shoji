import { describe, it, expect, beforeEach } from 'vitest'
import {
  registerFocusRegion,
  listFocusRegions,
  clearFocusRegions,
  paneRegionId
} from './focus-regions'

function stubRegion(id: string): {
  id: string
  element: HTMLElement
  focus: () => boolean
} {
  return { id, element: document.createElement('div'), focus: () => true }
}

beforeEach(() => {
  clearFocusRegions()
})

describe('focus region registry', () => {
  it('lists what has been registered', () => {
    registerFocusRegion(stubRegion('sidebar'))
    registerFocusRegion(stubRegion('terminalDock'))
    expect(listFocusRegions().map((region) => region.id)).toEqual(['sidebar', 'terminalDock'])
  })

  it('drops a region when its unregister function runs', () => {
    const unregister = registerFocusRegion(stubRegion('sidebar'))
    unregister()
    expect(listFocusRegions()).toEqual([])
  })

  it('keeps a re-registered region when the previous unregister runs late', () => {
    const unregisterFirst = registerFocusRegion(stubRegion('sidebar'))
    registerFocusRegion(stubRegion('sidebar'))
    unregisterFirst()
    expect(listFocusRegions().map((region) => region.id)).toEqual(['sidebar'])
  })

  it('builds pane region ids from the pane id', () => {
    expect(paneRegionId('abc')).toBe('pane:abc')
  })
})
