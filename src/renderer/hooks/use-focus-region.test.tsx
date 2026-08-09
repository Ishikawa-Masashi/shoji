import { describe, it, expect, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import { listFocusRegions, clearFocusRegions } from '@/lib/focus-regions'
import { useFocusRegion } from './use-focus-region'

function Region({ id, onFocus }: { id: string; onFocus: () => boolean }): React.JSX.Element {
  const ref = useFocusRegion(id, onFocus)
  return <div ref={ref} data-testid={id} />
}

beforeEach(() => {
  clearFocusRegions()
})

describe('useFocusRegion', () => {
  it('registers the element it is attached to', () => {
    const { getByTestId } = render(<Region id="sidebar" onFocus={() => true} />)
    const registered = listFocusRegions()
    expect(registered).toHaveLength(1)
    expect(registered[0].id).toBe('sidebar')
    expect(registered[0].element).toBe(getByTestId('sidebar'))
  })

  it('unregisters when the region unmounts, which is what makes hidden regions skip', () => {
    const { unmount } = render(<Region id="terminalDock" onFocus={() => true} />)
    unmount()
    expect(listFocusRegions()).toEqual([])
  })

  it('marks the element so the focused region is outlined', () => {
    // index.css keys the "you are here" outline off this attribute. Landing
    // focus somewhere invisible — a hidden textarea inside an editor — is
    // otherwise indistinguishable from the shortcut not firing at all.
    const { getByTestId, unmount } = render(<Region id="sidebar" onFocus={() => true} />)

    expect(getByTestId('sidebar').dataset.focusRegion).toBe('sidebar')

    const element = getByTestId('sidebar')
    unmount()
    expect(element.dataset.focusRegion).toBeUndefined()
  })

  it('calls the latest focus callback rather than the one from first render', () => {
    let called = ''
    const { rerender } = render(<Region id="sidebar" onFocus={() => ((called = 'first'), true)} />)
    rerender(<Region id="sidebar" onFocus={() => ((called = 'second'), true)} />)
    listFocusRegions()[0].focus()
    expect(called).toBe('second')
  })
})
