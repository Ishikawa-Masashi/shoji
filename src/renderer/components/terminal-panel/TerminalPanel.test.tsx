import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { useFolderStore } from '@/stores/folder-store'
import { useTerminalStore } from '@/stores/terminal-store'
import { useTerminalPanelStore } from '@/stores/terminal-panel-store'
import { focusFirstTarget } from '@/lib/focus-navigation'
import type { Terminal as StoreTerminal } from '@/types/folder'

// A minimal stand-in for @xterm/xterm's Terminal that behaves enough like the
// real thing for KeepAliveConnectedTerminal's DOM to matter: `.open()` mounts
// a real focusable element into the container, and `.focus()` actually moves
// jsdom's document.activeElement there. The rest of ConnectedTerminal only
// ever calls these through no-op-safe methods, mirroring the mocking already
// established in ConnectedTerminal.test.tsx. Wrapped in vi.hoisted because
// vi.mock factories are hoisted above normal module-level declarations.
const { MockTerminal } = vi.hoisted(() => {
  class MockTerminal {
    cols = 80
    rows = 24
    options: Record<string, unknown> = {}
    element: HTMLElement | undefined
    buffer = {
      active: {
        viewportY: 0,
        getLine: vi.fn(() => ({ translateToString: () => '' }))
      }
    }

    private textarea: HTMLTextAreaElement | null = null

    loadAddon = vi.fn()
    registerLinkProvider = vi.fn(() => ({ dispose: vi.fn() }))
    onData = vi.fn(() => ({ dispose: vi.fn() }))
    onResize = vi.fn(() => ({ dispose: vi.fn() }))
    onSelectionChange = vi.fn(() => ({ dispose: vi.fn() }))
    attachCustomKeyEventHandler = vi.fn()
    hasSelection = vi.fn(() => false)
    getSelection = vi.fn(() => '')
    selectAll = vi.fn()
    paste = vi.fn()
    write = vi.fn()
    clear = vi.fn()
    dispose = vi.fn()
    refresh = vi.fn()
    scrollToLine = vi.fn()

    open = (container: HTMLElement): void => {
      // The one piece of real xterm behaviour this scenario depends on: the
      // helper textarea `focusFirstTarget` looks for actually lives in the DOM.
      this.textarea = document.createElement('textarea')
      this.textarea.className = 'xterm-helper-textarea'
      container.appendChild(this.textarea)
    }

    focus = (): void => {
      this.textarea?.focus()
    }
  }

  return { MockTerminal }
})

vi.mock('@xterm/xterm', () => ({ Terminal: MockTerminal }))

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class MockFitAddon {
    fit = vi.fn()
    dispose = vi.fn()
  }
}))

vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: class MockWebglAddon {
    dispose = vi.fn()
    onContextLoss = vi.fn()
  }
}))

vi.mock('@/lib/api', () => ({
  terminalApi: {
    spawn: vi.fn(() => Promise.resolve({ success: true, data: { id: 'pty-x' } })),
    write: vi.fn(() => Promise.resolve({ success: true })),
    resize: vi.fn(() => Promise.resolve({ success: true })),
    kill: vi.fn(() => Promise.resolve({ success: true })),
    onData: vi.fn(() => vi.fn()),
    onExit: vi.fn(() => vi.fn()),
    onCwdChanged: vi.fn(() => vi.fn()),
    getCwd: vi.fn(() => Promise.resolve({ success: true, data: '' }))
  },
  systemApi: {
    getHomeDirectory: vi.fn(() => Promise.resolve({ success: true, data: '/home' })),
    onPowerResume: vi.fn(() => vi.fn())
  },
  clipboardApi: {
    readText: vi.fn(() => Promise.resolve({ success: true, data: '' })),
    writeText: vi.fn(() => Promise.resolve({ success: true }))
  },
  shellApi: {
    getAvailableShells: vi.fn(() =>
      Promise.resolve({ success: true, data: { default: null, available: [] } })
    )
  },
  persistenceApi: {
    writeDebounced: vi.fn(() => Promise.resolve({ success: true })),
    read: vi.fn(() => Promise.resolve({ success: true, data: null })),
    write: vi.fn(() => Promise.resolve({ success: true }))
  }
}))

vi.mock('@/lib/tauri-terminal-api', () => ({
  addRendererRef: vi.fn(() => Promise.resolve({ success: true })),
  removeRendererRef: vi.fn(() => Promise.resolve({ success: true }))
}))

vi.mock('@/lib/terminal-continuity-instrumentation', () => ({
  recordTerminalContinuityEvent: vi.fn(),
  getOrCreateFolderContinuityCorrelation: vi.fn(() => 'corr')
}))

vi.mock('@/hooks/use-terminal-restore', () => ({
  isTerminalPendingPtyAssignment: vi.fn(() => false)
}))

import { TerminalPanel } from './TerminalPanel'

function seedTerminal(id: string, ptyId: string, folderId: string): StoreTerminal {
  return { id, ptyId, name: id, folderId, shell: 'bash', cwd: '/repo' }
}

describe('TerminalPanel focus landing', () => {
  beforeEach(() => {
    global.ResizeObserver = class MockResizeObserver {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    } as unknown as typeof ResizeObserver

    vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 800,
      height: 600,
      top: 0,
      left: 0,
      bottom: 600,
      right: 800,
      x: 0,
      y: 0,
      toJSON: () => {}
    } as DOMRect)

    useFolderStore.setState({
      folders: [{ id: 'f1', name: 'Folder', color: 'blue', path: '/repo' }],
      activeFolderId: 'f1'
    })

    // Registration order matters for this test: the hidden terminal is seeded
    // first so it mounts (and auto-focuses) before the visible one, and its
    // wrapper is earlier in DOM order. A `focusFirstTarget` that fell back to
    // "first .xterm-helper-textarea in the container" would land here by
    // coincidence of DOM order even with the marker working, which is why the
    // assertion below checks the *visible* terminal's element specifically
    // rather than merely "some terminal got focus".
    useTerminalStore.setState({
      terminals: [seedTerminal('hidden-term', 'pty-hidden', 'f1'), seedTerminal('visible-term', 'pty-visible', 'f1')],
      activeTerminalId: 'visible-term'
    })
    useTerminalPanelStore.setState({ activeTabByFolder: { f1: 'visible-term' } })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    useTerminalPanelStore.getState().setVisible(false)
  })

  it('sends focus to the visible terminal, not the hidden one kept mounted for PTY continuity', () => {
    const { container } = render(<TerminalPanel />)

    // Two real xterm helper textareas exist in DOM order matching the seeded
    // terminal order: index 0 is the hidden terminal, index 1 the visible one.
    // A `focusFirstTarget` that ignored the active-surface marker and simply
    // took "first .xterm-helper-textarea in the container" would land on
    // index 0 — the hidden shell — which is exactly the regression this
    // guards against.
    const textareas = container.querySelectorAll('.xterm-helper-textarea')
    expect(textareas).toHaveLength(2)
    const [hiddenTextarea, visibleTextarea] = textareas

    // Deliberately move focus away first, so a false pass cannot be explained
    // by focus already sitting where we expect.
    ;(document.activeElement as HTMLElement | null)?.blur?.()

    const dockRoot = container.firstElementChild as HTMLElement
    expect(dockRoot).toBeTruthy()

    const landed = focusFirstTarget(dockRoot)

    expect(landed).toBe(true)
    expect(document.activeElement).toBe(visibleTextarea)
    expect(document.activeElement).not.toBe(hiddenTextarea)
  })
})
