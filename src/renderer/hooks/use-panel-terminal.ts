import { useCallback } from 'react'
import { toast } from 'sonner'
import { useActiveFolder, useActiveFolderId } from '@/stores/folder-store'
import { useTerminalStore, useTerminalActions } from '@/stores/terminal-store'
import { useTerminalPanelStore } from '@/stores/terminal-panel-store'
import { useDefaultShell, useMaxTerminalsPerFolder } from '@/stores/app-settings-store'
import { useUpdatePanelVisibility } from '@/hooks/use-app-settings'
import { terminalApi } from '@/lib/api'
import { resolveEnvForSpawn } from '@/lib/env-parser'

/**
 * Spawn a terminal in the bottom terminal panel — the only place terminals are
 * hosted. Shared by the panel's own tab bar and by the app-level entry points
 * (shortcut, command palette), so every route lands in the same dock.
 *
 * `shellName` is a shell path/name; omit it to use the folder or app default.
 */
export function useCreatePanelTerminal(): (shellName?: string) => Promise<void> {
  const activeFolder = useActiveFolder()
  const activeFolderId = useActiveFolderId()
  const appDefaultShell = useDefaultShell()
  const maxTerminals = useMaxTerminalsPerFolder()
  const { addTerminal, setTerminalPtyId } = useTerminalActions()
  const setActiveTab = useTerminalPanelStore((state) => state.setActiveTab)
  const updatePanelVisibility = useUpdatePanelVisibility()

  return useCallback(
    async (shellName?: string): Promise<void> => {
      if (!activeFolderId) return

      // Read the count at call time so rapid successive calls can't race past the cap
      const folderTerminalCount = useTerminalStore
        .getState()
        .terminals.filter((t) => t.folderId === activeFolderId).length
      if (folderTerminalCount >= maxTerminals) {
        toast.error(`Maximum ${maxTerminals} terminals per folder`)
        return
      }

      const shell = shellName || activeFolder?.defaultShell || appDefaultShell || undefined
      const cwd = activeFolder?.path
      const { env, hasFolderEnv } = resolveEnvForSpawn(activeFolder?.envVars, {})

      const spawnResult = await terminalApi.spawn({
        shell,
        cwd,
        ...(hasFolderEnv ? { env } : {})
      })
      if (!spawnResult.success) {
        toast.error(spawnResult.error || 'Failed to create terminal')
        return
      }

      const terminal = addTerminal(
        `Terminal ${folderTerminalCount + 1}`,
        activeFolderId,
        shell,
        cwd
      )
      setTerminalPtyId(terminal.id, spawnResult.data.id)
      // Selects in both the dock and the terminal store
      setActiveTab(activeFolderId, terminal.id)

      // A new terminal is useless behind a hidden dock
      void updatePanelVisibility('terminalPanelVisible', true).catch((error) => {
        console.error('Failed to reveal the terminal panel:', error)
      })
    },
    [
      activeFolder?.defaultShell,
      activeFolder?.path,
      activeFolder?.envVars,
      activeFolderId,
      appDefaultShell,
      maxTerminals,
      addTerminal,
      setTerminalPtyId,
      setActiveTab,
      updatePanelVisibility
    ]
  )
}
