import { useEffect, useCallback } from 'react'
import { useAppSettingsStore } from '@/stores/app-settings-store'
import { useTerminalPanelStore } from '@/stores/terminal-panel-store'
import { persistenceApi, terminalApi } from '@/lib/api'
import type { AppSettings, SidebarViewId } from '@/types/settings'
import { DEFAULT_APP_SETTINGS, APP_SETTINGS_KEY } from '@/types/settings'

// Registry of persisted panel-visibility settings. Adding a toggleable panel
// means adding a single entry here — the write queue, snapshot, loader, and
// reset logic all derive from this list.
// `null` marks a setting the UI reads directly — the sidebar and its view are
// taken straight from settings, so there is no second copy to keep in sync.
const PANEL_VISIBILITY_APPLIERS: Record<
  string,
  ((visible: boolean) => void) | null
> = {
  sidebarVisible: null,
  rightSidebarVisible: null,
  terminalPanelVisible: (visible) => useTerminalPanelStore.getState().setVisible(visible)
}

const PANEL_SETTING_KEYS = Object.keys(PANEL_VISIBILITY_APPLIERS) as PanelSettingKey[]

type PanelSettingKey = 'sidebarVisible' | 'rightSidebarVisible' | 'terminalPanelVisible'

/**
 * Read the sidebar view out of settings written by an older build, where each
 * view had its own `*Visible` flag.
 */
function migrateSidebarView(persisted: AppSettings, merged: AppSettings): SidebarViewId {
  if (typeof persisted.sidebarView === 'string') return merged.sidebarView
  const legacy = persisted as unknown as Record<string, unknown>
  if (legacy.gitVisible === true) return 'git'
  return DEFAULT_APP_SETTINGS.sidebarView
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

        // The sidebar view used to be a boolean per view. Carry the old
        // selection over; settings written when the filer was a sidebar view
        // have no equivalent now that it is a workspace tab, so they land on
        // the default rather than on a view that no longer exists.
        settings = { ...settings, sidebarView: migrateSidebarView(result.data, settings) }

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
