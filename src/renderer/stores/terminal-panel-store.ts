import { create } from 'zustand'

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
  setActiveTab: (projectId: string, terminalId: string | null) => void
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
  setActiveTab: (projectId, terminalId): void =>
    set((state) => ({
      activeTabByProject: { ...state.activeTabByProject, [projectId]: terminalId }
    }))
}))

export function useTerminalPanelVisible(): boolean {
  return useTerminalPanelStore((state) => state.isVisible)
}
