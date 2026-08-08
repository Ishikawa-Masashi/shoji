import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TitleBar } from './TitleBar'

vi.mock('@/lib/api', () => ({
  windowApi: {
    minimize: vi.fn(),
    toggleMaximize: vi.fn(),
    close: vi.fn(),
    onMaximizeChange: vi.fn(() => () => { /* noop */ })
  }
}))

vi.mock('@/components/TitleBarShortcutsPopover', () => ({
  TitleBarShortcutsPopover: () => <button type="button">Shortcuts</button>
}))

const { windowApi } = await import('@/lib/api')

function renderTitleBar() {
  render(
    <MemoryRouter>
      <TitleBar />
    </MemoryRouter>
  )
}

describe('TitleBar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // The native frame is disabled on every platform, so the HTML bar is the
  // only place these controls can live — including macOS, which used to rely
  // on native traffic lights.
  it('renders window controls unconditionally', () => {
    renderTitleBar()

    expect(screen.getByLabelText('Minimize window')).toBeInTheDocument()
    expect(screen.getByLabelText('Maximize window')).toBeInTheDocument()
    expect(screen.getByLabelText('Close window')).toBeInTheDocument()
  })

  // macOS traffic-light order, left of the app name — the frameless window
  // has to reproduce the placement of the native frame it replaced.
  it('places the window controls left of the app name in macOS order', () => {
    renderTitleBar()

    const order = ['Close window', 'Minimize window', 'Maximize window'].map(
      (label) => screen.getByLabelText(label)
    )
    const appName = screen.getByText('shoji')

    for (const [index, button] of order.entries()) {
      expect(
        button.compareDocumentPosition(appName) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy()

      const next = order[index + 1]
      if (next) {
        expect(
          button.compareDocumentPosition(next) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy()
      }
    }
  })

  it('drives the window through the window API', () => {
    renderTitleBar()

    fireEvent.click(screen.getByLabelText('Minimize window'))
    expect(windowApi.minimize).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByLabelText('Maximize window'))
    expect(windowApi.toggleMaximize).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByLabelText('Close window'))
    expect(windowApi.close).toHaveBeenCalledTimes(1)
  })

  // Tauri matches the exact mousedown target, so the attribute has to sit on
  // the header itself and on every filler element the cursor can land on.
  it('marks the header and its filler areas as a drag region', () => {
    const { container } = render(
      <MemoryRouter>
        <TitleBar />
      </MemoryRouter>
    )

    const header = container.querySelector('header')
    expect(header).toHaveAttribute('data-tauri-drag-region')
    expect(
      header?.querySelectorAll('[data-tauri-drag-region]').length
    ).toBeGreaterThan(0)
  })

  // Buttons must stay clickable: a drag region on them would swallow clicks.
  it('keeps window controls out of the drag region', () => {
    renderTitleBar()

    for (const label of ['Minimize window', 'Maximize window', 'Close window']) {
      expect(screen.getByLabelText(label)).not.toHaveAttribute(
        'data-tauri-drag-region'
      )
    }
  })
})
