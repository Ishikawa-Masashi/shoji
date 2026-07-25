import { describe, it, expect, beforeEach } from 'vitest'
import { useTerminalPanelStore } from './terminal-panel-store'
import { useTerminalStore } from './terminal-store'

beforeEach(() => {
  useTerminalPanelStore.setState({
    activeTabByProject: {},
    pendingCloseTerminalId: null
  })
  useTerminalStore.setState({ terminals: [], activeTerminalId: '' })
})

describe('terminal-panel-store', () => {
  describe('setActiveTab', () => {
    it('mirrors the selection into the terminal store', () => {
      useTerminalPanelStore.getState().setActiveTab('project-a', 'terminal-1')

      expect(useTerminalPanelStore.getState().activeTabByProject['project-a']).toBe('terminal-1')
      expect(useTerminalStore.getState().activeTerminalId).toBe('terminal-1')
    })

    it('keeps a per-project selection', () => {
      useTerminalPanelStore.getState().setActiveTab('project-a', 'terminal-1')
      useTerminalPanelStore.getState().setActiveTab('project-b', 'terminal-2')

      const { activeTabByProject } = useTerminalPanelStore.getState()
      expect(activeTabByProject['project-a']).toBe('terminal-1')
      expect(activeTabByProject['project-b']).toBe('terminal-2')
    })

    it('clears only the panel tab when passed null', () => {
      useTerminalPanelStore.getState().setActiveTab('project-a', 'terminal-1')

      useTerminalPanelStore.getState().setActiveTab('project-a', null)

      expect(useTerminalPanelStore.getState().activeTabByProject['project-a']).toBeNull()
      // Closing a terminal lets the terminal store pick the next active one
      expect(useTerminalStore.getState().activeTerminalId).toBe('terminal-1')
    })
  })

  describe('requestCloseTerminal', () => {
    it('posts and clears a close request for the panel to pick up', () => {
      useTerminalPanelStore.getState().requestCloseTerminal('terminal-1')
      expect(useTerminalPanelStore.getState().pendingCloseTerminalId).toBe('terminal-1')

      useTerminalPanelStore.getState().requestCloseTerminal(null)
      expect(useTerminalPanelStore.getState().pendingCloseTerminalId).toBeNull()
    })
  })
})
