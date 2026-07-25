import { useCallback } from 'react'
import { toast } from 'sonner'
import { useActiveProject, useActiveProjectId } from '@/stores/project-store'
import { useTerminalStore, useTerminalActions } from '@/stores/terminal-store'
import { useTerminalPanelStore } from '@/stores/terminal-panel-store'
import { useDefaultShell, useMaxTerminalsPerProject } from '@/stores/app-settings-store'
import { useUpdatePanelVisibility } from '@/hooks/use-app-settings'
import { terminalApi } from '@/lib/api'
import { resolveEnvForSpawn } from '@/lib/env-parser'

/**
 * Spawn a terminal in the bottom terminal panel — the only place terminals are
 * hosted. Shared by the panel's own tab bar and by the app-level entry points
 * (shortcut, command palette), so every route lands in the same dock.
 *
 * `shellName` is a shell path/name; omit it to use the project or app default.
 */
export function useCreatePanelTerminal(): (shellName?: string) => Promise<void> {
  const activeProject = useActiveProject()
  const activeProjectId = useActiveProjectId()
  const appDefaultShell = useDefaultShell()
  const maxTerminals = useMaxTerminalsPerProject()
  const { addTerminal, setTerminalPtyId } = useTerminalActions()
  const setActiveTab = useTerminalPanelStore((state) => state.setActiveTab)
  const updatePanelVisibility = useUpdatePanelVisibility()

  return useCallback(
    async (shellName?: string): Promise<void> => {
      if (!activeProjectId) return

      // Read the count at call time so rapid successive calls can't race past the cap
      const projectTerminalCount = useTerminalStore
        .getState()
        .terminals.filter((t) => t.projectId === activeProjectId).length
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
        cwd
      )
      setTerminalPtyId(terminal.id, spawnResult.data.id)
      // Selects in both the dock and the terminal store
      setActiveTab(activeProjectId, terminal.id)

      // A new terminal is useless behind a hidden dock
      void updatePanelVisibility('terminalPanelVisible', true).catch((error) => {
        console.error('Failed to reveal the terminal panel:', error)
      })
    },
    [
      activeProject?.defaultShell,
      activeProject?.path,
      activeProject?.envVars,
      activeProjectId,
      appDefaultShell,
      maxTerminals,
      addTerminal,
      setTerminalPtyId,
      setActiveTab,
      updatePanelVisibility
    ]
  )
}
