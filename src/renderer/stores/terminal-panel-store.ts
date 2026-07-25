import { create } from 'zustand'
import { useTerminalStore } from './terminal-store'

const HEIGHT_STORAGE_KEY = 'termul:terminal-panel-height'
export const TERMINAL_PANEL_MIN_HEIGHT = 120
export const TERMINAL_PANEL_MAX_HEIGHT = 900
const DEFAULT_HEIGHT = 280

function clampHeight(h: number): number {
  return Math.min(TERMINAL_PANEL_MAX_HEIGHT, Math.max(TERMINAL_PANEL_MIN_HEIGHT, h))
}

function loadHeight(): number {
  try {
    const saved = window.localStorage?.getItem(HEIGHT_STORAGE_KEY)
    const n = saved ? Number(saved) : NaN
    return Number.isFinite(n) ? clampHeight(n) : DEFAULT_HEIGHT
  } catch {
    return DEFAULT_HEIGHT
  }
}

interface TerminalPanelState {
  isVisible: boolean
  setVisible: (visible: boolean) => void
  /** Dock height in pixels, persisted across sessions. */
  height: number
  setHeight: (height: number) => void
  /** Active terminal tab per project — the panel keeps its own selection. */
  activeTabByProject: Record<string, string | null>
  /**
   * Select the dock's terminal for a project. Selection is tracked twice — here
   * per project, and as the terminal store's global `activeTerminalId` that the
   * status bar and command routing read — so this mirrors into the terminal
   * store to keep the two from drifting. Passing null only clears the panel's
   * tab (closing a terminal lets the terminal store pick the next active one).
   */
  setActiveTab: (projectId: string, terminalId: string | null) => void
  /**
   * Terminal an app-level shortcut asked to close. The panel owns the close flow
   * (confirmation included), so callers outside the dock post the request here.
   */
  pendingCloseTerminalId: string | null
  requestCloseTerminal: (terminalId: string | null) => void
}

export const useTerminalPanelStore = create<TerminalPanelState>((set) => ({
  isVisible: false,
  setVisible: (visible): void => set({ isVisible: visible }),

  height: loadHeight(),
  setHeight: (height): void => {
    const clamped = clampHeight(height)
    try {
      window.localStorage?.setItem(HEIGHT_STORAGE_KEY, String(clamped))
    } catch {
      // Ignore storage failures in restricted environments.
    }
    set({ height: clamped })
  },

  activeTabByProject: {},
  setActiveTab: (projectId, terminalId): void => {
    if (terminalId && useTerminalStore.getState().activeTerminalId !== terminalId) {
      useTerminalStore.getState().selectTerminal(terminalId)
    }
    set((state) => ({
      activeTabByProject: { ...state.activeTabByProject, [projectId]: terminalId }
    }))
  },

  pendingCloseTerminalId: null,
  requestCloseTerminal: (terminalId): void => set({ pendingCloseTerminalId: terminalId })
}))

export function useTerminalPanelVisible(): boolean {
  return useTerminalPanelStore((state) => state.isVisible)
}
