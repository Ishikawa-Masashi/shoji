import { useEffect, useCallback } from 'react'
import { useAppSettingsStore } from '@/stores/app-settings-store'
import { useFileExplorerStore } from '@/stores/file-explorer-store'
import { useFilerStore } from '@/stores/filer-store'
import { useGitStore } from '@/stores/git-store'
import { useTerminalPanelStore } from '@/stores/terminal-panel-store'
import { persistenceApi, terminalApi } from '@/lib/api'
import type { AppSettings } from '@/types/settings'
import { DEFAULT_APP_SETTINGS, APP_SETTINGS_KEY } from '@/types/settings'

// Registry of persisted panel-visibility settings. Adding a toggleable panel
// means adding a single entry here — the write queue, snapshot, loader, and
// reset logic all derive from this list.
const PANEL_SETTING_KEYS = [
  'sidebarVisible',
  'fileExplorerVisible',
  'filerVisible',
  'gitVisible',
  'terminalPanelVisible'
] as const

type PanelSettingKey = (typeof PANEL_SETTING_KEYS)[number]

// How a setting applies to the UI store that mirrors it. `sidebarVisible` has
// no entry on purpose: the sidebar reads the setting directly, so there is no
// second copy of the flag to keep in sync.
const PANEL_VISIBILITY_APPLIERS: Partial<
  Record<PanelSettingKey, (visible: boolean) => void>
> = {
  fileExplorerVisible: (visible) => useFileExplorerStore.getState().setVisible(visible),
  filerVisible: (visible) => useFilerStore.getState().setVisible(visible),
  gitVisible: (visible) => useGitStore.getState().setVisible(visible),
  terminalPanelVisible: (visible) => useTerminalPanelStore.getState().setVisible(visible)
}

type PanelWriteRequest = {
  panel: PanelSettingKey
  visible: boolean
  requestId: number
  revision: number
}

let panelWriteChain: Promise<void> = Promise.resolve()
const panelWriteRequestIds = Object.fromEntries(
  PANEL_SETTING_KEYS.map((key) => [key, 0])
) as Record<PanelSettingKey, number>
let panelWriteRevision = 0
let lastSuccessfulPanelWriteRevision = 0
let persistedPanelSettingsSnapshot: AppSettings = { ...DEFAULT_APP_SETTINGS }
let pendingPanelWriteCount = 0
let pendingPanelWriteWaiters: Array<() => void> = []

function notifyPanelWriteSettled(): void {
  if (pendingPanelWriteCount === 0 && pendingPanelWriteWaiters.length > 0) {
    const waiters = pendingPanelWriteWaiters
    pendingPanelWriteWaiters = []
    waiters.forEach((resolve) => {
      resolve()
    })
  }
}

function syncPersistedPanelSettingsSnapshot(settings: AppSettings): void {
  persistedPanelSettingsSnapshot = { ...settings }
}

function buildPanelWriteSnapshot(request: PanelWriteRequest): AppSettings {
  const currentSettings = useAppSettingsStore.getState().settings

  return {
    ...currentSettings,
    ...(Object.fromEntries(
      PANEL_SETTING_KEYS.map((key) => [key, persistedPanelSettingsSnapshot[key]])
    ) as Record<PanelSettingKey, boolean>),
    [request.panel]: request.visible
  }
}

function enqueuePanelWrite(request: PanelWriteRequest): Promise<void> {
  pendingPanelWriteCount += 1
  const run = panelWriteChain.then(async () => {
    const settingsSnapshot = buildPanelWriteSnapshot(request)
    const result = await persistenceApi.write(APP_SETTINGS_KEY, settingsSnapshot)

    if (!result.success) {
      const isLatestPanelRequest = panelWriteRequestIds[request.panel] === request.requestId
      const canRollbackToLastPersistedValue = request.revision > lastSuccessfulPanelWriteRevision

      if (isLatestPanelRequest && canRollbackToLastPersistedValue) {
        const rollbackValue = persistedPanelSettingsSnapshot[request.panel]
        useAppSettingsStore.getState().updateSetting(request.panel, rollbackValue)
        applyPanelVisibilityToUi(request.panel, rollbackValue)
      }

      throw new Error(result.error || `Failed to persist ${request.panel}`)
    }

    syncPersistedPanelSettingsSnapshot(settingsSnapshot)
    lastSuccessfulPanelWriteRevision = request.revision
  })
  panelWriteChain = run.catch(() => undefined)

  return run.finally(() => {
    pendingPanelWriteCount = Math.max(0, pendingPanelWriteCount - 1)
    notifyPanelWriteSettled()
  })
}

export async function waitForPendingAppSettingsPersistence(): Promise<void> {
  await panelWriteChain.catch(() => undefined)

  if (pendingPanelWriteCount === 0) {
    return
  }

  await new Promise<void>((resolve) => {
    pendingPanelWriteWaiters.push(resolve)
  })
}

export function resetAppSettingsPersistenceQueueForTests(): void {
  panelWriteChain = Promise.resolve()
  for (const key of PANEL_SETTING_KEYS) {
    panelWriteRequestIds[key] = 0
  }
  panelWriteRevision = 0
  lastSuccessfulPanelWriteRevision = 0
  persistedPanelSettingsSnapshot = { ...DEFAULT_APP_SETTINGS }
  pendingPanelWriteCount = 0
  pendingPanelWriteWaiters = []
}

function applyPanelVisibilityToUi(panel: PanelSettingKey, visible: boolean): void {
  PANEL_VISIBILITY_APPLIERS[panel]?.(visible)
}

export function useAppSettingsLoader(): void {
  const setSettings = useAppSettingsStore((state) => state.setSettings)

  useEffect(() => {
    async function load(): Promise<void> {
      const result = await persistenceApi.read<AppSettings>(APP_SETTINGS_KEY)
      let settings: AppSettings

      if (result.success && result.data) {
        const migratedToDockOnlyTerminals = result.data.terminalPanelMigrated === true

        // Merge with defaults to handle any missing keys from older versions
        settings = { ...DEFAULT_APP_SETTINGS, ...result.data }

        // Migrate persisted "canvas" renderer preference to "dom"
        // xterm 6.0 removed @xterm/addon-canvas; DOM is now the built-in fallback
        if ((settings as unknown as Record<string, unknown>).terminalRenderer === 'canvas') {
          settings = { ...settings, terminalRenderer: 'dom' as const }
        }

        // Terminals used to live in workspace panes. Reveal the dock once for
        // settings saved before the move, then persist so a later hide sticks.
        if (!migratedToDockOnlyTerminals) {
          settings = { ...settings, terminalPanelVisible: true, terminalPanelMigrated: true }
          const writeResult = await persistenceApi.write(APP_SETTINGS_KEY, settings)
          if (!writeResult.success) {
            console.error('Failed to persist terminal panel migration:', writeResult.error)
          }
        }

        setSettings(settings)
      } else {
        settings = DEFAULT_APP_SETTINGS
        setSettings(settings)
      }

      syncPersistedPanelSettingsSnapshot(settings)

      for (const key of PANEL_SETTING_KEYS) {
        applyPanelVisibilityToUi(key, settings[key])
      }

      // Apply orphan detection settings to PtyManager after settings load
      try {
        await terminalApi.updateOrphanDetection(
          settings.orphanDetectionEnabled,
          settings.orphanDetectionTimeout
        )
      } catch (error) {
        console.error('Failed to apply orphan detection settings:', error)
      }
    }
    load()
  }, [setSettings])
}

export function useUpdateAppSetting<K extends keyof AppSettings>(): (
  key: K,
  value: AppSettings[K]
) => Promise<void> {
  const updateSetting = useAppSettingsStore((state) => state.updateSetting)

  return useCallback(
    async (key: K, value: AppSettings[K]) => {
      updateSetting(key, value)
      // Use callback to get the latest state after update
      // Note: Zustand updates are synchronous, so getState() after updateSetting() returns updated state
      const updatedSettings = useAppSettingsStore.getState().settings
      await persistenceApi.writeDebounced(APP_SETTINGS_KEY, updatedSettings)
    },
    [updateSetting]
  )
}

export function useUpdatePanelVisibility(): (
  panel: PanelSettingKey,
  visible: boolean
) => Promise<void> {
  const updateSetting = useAppSettingsStore((state) => state.updateSetting)

  return useCallback(
    async (panel: PanelSettingKey, visible: boolean) => {
      const requestId = ++panelWriteRequestIds[panel]
      const request: PanelWriteRequest = {
        panel,
        visible,
        requestId,
        revision: ++panelWriteRevision
      }

      updateSetting(panel, visible)
      applyPanelVisibilityToUi(panel, visible)

      return enqueuePanelWrite(request)
    },
    [updateSetting]
  )
}

export function useResetAppSettings(): () => Promise<void> {
  const resetToDefaults = useAppSettingsStore((state) => state.resetToDefaults)

  return useCallback(async () => {
    resetToDefaults()
    for (const key of PANEL_SETTING_KEYS) {
      applyPanelVisibilityToUi(key, DEFAULT_APP_SETTINGS[key])
    }

    const result = await persistenceApi.write(APP_SETTINGS_KEY, DEFAULT_APP_SETTINGS)
    if (result.success) {
      syncPersistedPanelSettingsSnapshot(DEFAULT_APP_SETTINGS)
    }
  }, [resetToDefaults])
}
