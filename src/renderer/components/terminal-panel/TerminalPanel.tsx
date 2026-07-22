import { useCallback } from 'react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { ConnectedTerminal } from '@/components/terminal/ConnectedTerminal'
import { TerminalTabBar } from '@/components/TerminalTabBar'
import { useActiveProject, useActiveProjectId } from '@/stores/project-store'
import { useTerminalStore, useTerminalActions } from '@/stores/terminal-store'
import { useTerminalPanelStore } from '@/stores/terminal-panel-store'
import { useDefaultShell, useMaxTerminalsPerProject } from '@/stores/app-settings-store'
import { terminalApi } from '@/lib/api'
import { resolveEnvForSpawn } from '@/lib/env-parser'

/**
 * Bottom-docked terminal panel. Hosts its own set of terminals per project —
 * independent of the workspace pane terminals — with a tab bar. Terminals are
 * tagged `location: 'panel'` in the terminal store so the workspace pane logic
 * ignores them (see WorkspaceLayout's ensure pass).
 */
export function TerminalPanel(): React.JSX.Element {
  const activeProject = useActiveProject()
  const activeProjectId = useActiveProjectId()
  const appDefaultShell = useDefaultShell()
  const maxTerminals = useMaxTerminalsPerProject()
  const { addTerminal, closeTerminal, renameTerminal, reorderTerminals, setTerminalPtyId } =
    useTerminalActions()

  const allTerminals = useTerminalStore((state) => state.terminals)
  const panelTerminals = allTerminals.filter(
    (terminal) => terminal.location === 'panel' && terminal.projectId === activeProjectId
  )

  const activeTabId = useTerminalPanelStore(
    (state) => state.activeTabByProject[activeProjectId ?? ''] ?? null
  )
  const setActiveTab = useTerminalPanelStore((state) => state.setActiveTab)

  // Fall back to the first terminal when the stored selection no longer exists.
  const activeTerminal = panelTerminals.find((t) => t.id === activeTabId) ?? panelTerminals[0]
  const activeTerminalId = activeTerminal?.id ?? ''

  const createTerminal = useCallback(
    async (shellName?: string): Promise<void> => {
      if (!activeProjectId) return
      const projectTerminalCount = allTerminals.filter(
        (t) => t.projectId === activeProjectId
      ).length
      if (projectTerminalCount >= maxTerminals) {
        toast.error(`Maximum ${maxTerminals} terminals per project`)
        return
      }

      const shell = shellName || activeProject?.defaultShell || appDefaultShell || undefined
      const cwd = activeProject?.path
      const { env, hasProjectEnv } = resolveEnvForSpawn(activeProject?.envVars, {})

      const spawnResult = await terminalApi.spawn({
        shell,
        cwd,
        ...(hasProjectEnv ? { env } : {})
      })
      if (!spawnResult.success) {
        toast.error(spawnResult.error || 'Failed to create terminal')
        return
      }

      const terminal = addTerminal(
        `Terminal ${projectTerminalCount + 1}`,
        activeProjectId,
        shell,
        cwd,
        undefined,
        'panel'
      )
      setTerminalPtyId(terminal.id, spawnResult.data.id)
      setActiveTab(activeProjectId, terminal.id)
    },
    [
      activeProject?.defaultShell,
      activeProject?.path,
      activeProject?.envVars,
      activeProjectId,
      allTerminals,
      appDefaultShell,
      maxTerminals,
      addTerminal,
      setTerminalPtyId,
      setActiveTab
    ]
  )

  const handleClose = useCallback(
    async (id: string): Promise<void> => {
      if (!activeProjectId) return
      const terminal = allTerminals.find((t) => t.id === id)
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
    },
    [activeProjectId, allTerminals, panelTerminals, activeTabId, closeTerminal, setActiveTab]
  )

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
        onCloseTerminal={(id) => void handleClose(id)}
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
          panelTerminals.map((terminal) => {
            const isVisible = terminal.id === activeTerminalId
            return (
              <div
                key={terminal.id}
                className={cn(
                  'w-full h-full',
                  !isVisible && 'absolute inset-0 invisible'
                )}
              >
                <ConnectedTerminal
                  terminalId={terminal.ptyId}
                  storeTerminalId={terminal.id}
                  autoSpawn={false}
                  spawnOptions={{
                    projectId: terminal.projectId,
                    shell: terminal.shell,
                    cwd: terminal.cwd
                  }}
                  onBoundToStoreTerminal={(ptyId) => {
                    if (terminal.ptyId !== ptyId) setTerminalPtyId(terminal.id, ptyId)
                  }}
                  initialScrollback={terminal.pendingScrollback}
                  className="w-full h-full"
                  isVisible={isVisible}
                />
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
