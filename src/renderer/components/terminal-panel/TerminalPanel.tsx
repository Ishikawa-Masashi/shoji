import { useCallback, useEffect, useState } from 'react'
import { KeepAliveConnectedTerminal } from '@/components/terminal/KeepAliveConnectedTerminal'
import { TerminalTabBar } from '@/components/TerminalTabBar'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { useActiveProject, useActiveProjectId } from '@/stores/project-store'
import { useTerminalActions, useTerminals } from '@/stores/terminal-store'
import { useTerminalPanelStore } from '@/stores/terminal-panel-store'
import { useConfirmTerminalClose, useDefaultShell } from '@/stores/app-settings-store'
import { useUpdateAppSetting } from '@/hooks/use-app-settings'
import { useCreatePanelTerminal } from '@/hooks/use-panel-terminal'
import { terminalApi } from '@/lib/api'

/**
 * Bottom-docked terminal panel. This is the only host for terminals — workspace
 * panes carry editor and browser tabs only — so it shows every terminal that
 * belongs to the active project.
 */
export function TerminalPanel(): React.JSX.Element {
  const activeProject = useActiveProject()
  const activeProjectId = useActiveProjectId()
  const appDefaultShell = useDefaultShell()
  const confirmTerminalClose = useConfirmTerminalClose()
  const updateAppSetting = useUpdateAppSetting()
  const { closeTerminal, renameTerminal, reorderTerminals } = useTerminalActions()
  const createTerminal = useCreatePanelTerminal()

  const [closingTerminalIds, setClosingTerminalIds] = useState<string[]>([])
  const [closeConfirmTerminalId, setCloseConfirmTerminalId] = useState<string | null>(null)
  const [closeConfirmLoading, setCloseConfirmLoading] = useState(false)
  const [closeConfirmRememberChoice, setCloseConfirmRememberChoice] = useState(false)

  const pendingCloseTerminalId = useTerminalPanelStore(
    (state) => state.pendingCloseTerminalId
  )
  const requestCloseTerminal = useTerminalPanelStore(
    (state) => state.requestCloseTerminal
  )

  // Project-filtered subscription so other projects' terminal output does not
  // re-render the dock
  const panelTerminals = useTerminals()

  const activeTabId = useTerminalPanelStore(
    (state) => state.activeTabByProject[activeProjectId ?? ''] ?? null
  )
  const setActiveTab = useTerminalPanelStore((state) => state.setActiveTab)

  // Fall back to the first terminal when the stored selection no longer exists
  const activeTerminal =
    panelTerminals.find((t) => t.id === activeTabId) ?? panelTerminals[0]
  const activeTerminalId = activeTerminal?.id ?? ''

  // Commit that fallback, so the rest of the app (status bar, command routing)
  // follows the terminal the dock actually shows
  useEffect(() => {
    if (activeProjectId && activeTerminalId && activeTerminalId !== activeTabId) {
      setActiveTab(activeProjectId, activeTerminalId)
    }
  }, [activeProjectId, activeTerminalId, activeTabId, setActiveTab])

  const handleClose = useCallback(
    async (id: string): Promise<void> => {
      if (!activeProjectId) return
      setClosingTerminalIds((current) => [...current, id])
      try {
        const terminal = panelTerminals.find((t) => t.id === id)
        if (terminal?.ptyId) {
          await terminalApi.kill(terminal.ptyId).catch(() => {
            // The store record is still removed below even if the kill fails.
          })
        }
        // Move selection off the closing terminal before it disappears.
        if (activeTabId === id) {
          const nextActive = panelTerminals.find((t) => t.id !== id)
          setActiveTab(activeProjectId, nextActive?.id ?? null)
        }
        closeTerminal(id, activeProjectId)
      } finally {
        setClosingTerminalIds((current) => current.filter((closingId) => closingId !== id))
      }
    },
    [activeProjectId, panelTerminals, activeTabId, closeTerminal, setActiveTab]
  )

  // Closing is confirmed unless the user opted out — the panel owns this flow for
  // every entry point, including the app-level close shortcut.
  const requestClose = useCallback(
    (id: string): void => {
      if (closingTerminalIds.includes(id)) return
      if (!confirmTerminalClose) {
        void handleClose(id)
        return
      }
      setCloseConfirmRememberChoice(false)
      setCloseConfirmTerminalId(id)
    },
    [closingTerminalIds, confirmTerminalClose, handleClose]
  )

  // Close requests posted from outside the dock (the global close shortcut)
  useEffect(() => {
    if (!pendingCloseTerminalId) return
    requestCloseTerminal(null)
    if (panelTerminals.some((t) => t.id === pendingCloseTerminalId)) {
      requestClose(pendingCloseTerminalId)
    }
  }, [pendingCloseTerminalId, panelTerminals, requestClose, requestCloseTerminal])

  const handleConfirmClose = useCallback(async (): Promise<void> => {
    if (!closeConfirmTerminalId) return
    setCloseConfirmLoading(true)
    try {
      if (closeConfirmRememberChoice) {
        await updateAppSetting('confirmTerminalClose', false)
      }
      await handleClose(closeConfirmTerminalId)
      setCloseConfirmTerminalId(null)
      setCloseConfirmRememberChoice(false)
    } finally {
      setCloseConfirmLoading(false)
    }
  }, [closeConfirmRememberChoice, closeConfirmTerminalId, handleClose, updateAppSetting])

  const handleCancelClose = useCallback((): void => {
    if (closeConfirmLoading) return
    setCloseConfirmRememberChoice(false)
    setCloseConfirmTerminalId(null)
  }, [closeConfirmLoading])

  const handleSelect = useCallback(
    (id: string): void => {
      if (activeProjectId) setActiveTab(activeProjectId, id)
    },
    [activeProjectId, setActiveTab]
  )

  const handleReorder = useCallback(
    (orderedIds: string[]): void => {
      if (activeProjectId) reorderTerminals(activeProjectId, orderedIds)
    },
    [activeProjectId, reorderTerminals]
  )

  if (!activeProject) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
        No active project
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-background min-h-0">
      <TerminalTabBar
        terminals={panelTerminals}
        activeTerminalId={activeTerminalId}
        onSelectTerminal={handleSelect}
        onCloseTerminal={requestClose}
        onNewTerminal={() => void createTerminal()}
        onNewTerminalWithShell={(shell) => void createTerminal(shell.path)}
        onRenameTerminal={renameTerminal}
        onReorderTerminals={handleReorder}
        defaultShell={activeProject?.defaultShell || appDefaultShell}
      />

      <div className="flex-1 min-h-0 relative">
        {panelTerminals.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
            No terminals — press + to open one.
          </div>
        ) : (
          panelTerminals.map((terminal) => (
            <KeepAliveConnectedTerminal
              key={terminal.id}
              terminal={terminal}
              isVisible={terminal.id === activeTerminalId}
            />
          ))
        )}
      </div>

      <ConfirmDialog
        isOpen={closeConfirmTerminalId !== null}
        title="Close Terminal"
        message={`Are you sure you want to close "${
          panelTerminals.find((t) => t.id === closeConfirmTerminalId)?.name ??
          'this terminal'
        }"? Any running processes will be terminated.`}
        confirmLabel="Close"
        cancelLabel="Cancel"
        variant="danger"
        isLoading={closeConfirmLoading}
        onConfirm={handleConfirmClose}
        onCancel={handleCancelClose}
      >
        <label className="flex items-center gap-2 text-xs text-muted-foreground select-none">
          <input
            type="checkbox"
            checked={closeConfirmRememberChoice}
            onChange={(e) => setCloseConfirmRememberChoice(e.target.checked)}
            disabled={closeConfirmLoading}
            className="rounded border-border bg-background"
          />
          Don&apos;t ask again when closing terminals
        </label>
      </ConfirmDialog>
    </div>
  )
}
