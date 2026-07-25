import { useCallback } from 'react'
import { SIDEBAR_VIEWS } from '@/sidebar-views'
import type { SidebarView, SidebarViewSettingKey } from '@/sidebar-views'
import { useAppSettings, useAppSettingsStore } from '@/stores/app-settings-store'
import { useUpdatePanelVisibility } from '@/hooks/use-app-settings'

interface UseSidebarView {
  views: SidebarView[]
  /** The currently shown view, or null when the sidebar is collapsed. */
  activeView: SidebarView | null
  /** Show `key` and hide every other view; pass null to collapse. */
  switchTo: (key: SidebarViewSettingKey | null) => Promise<void>
  /** Toggle `key`: collapse if it is already active, otherwise switch to it. */
  toggle: (key: SidebarViewSettingKey) => Promise<void>
}

/**
 * Single-view sidebar switcher. The registered views are mutually exclusive —
 * showing one hides the others — so the sidebar always displays at most one.
 */
export function useSidebarView(): UseSidebarView {
  const settings = useAppSettings()
  const updatePanelVisibility = useUpdatePanelVisibility()

  const activeView = SIDEBAR_VIEWS.find((view) => settings[view.settingKey]) ?? null

  const switchTo = useCallback(
    async (key: SidebarViewSettingKey | null): Promise<void> => {
      const current = useAppSettingsStore.getState().settings
      // Only write the flags that actually change.
      await Promise.all(
        SIDEBAR_VIEWS.filter(
          (view) => current[view.settingKey] !== (view.settingKey === key)
        ).map((view) => updatePanelVisibility(view.settingKey, view.settingKey === key))
      )
    },
    [updatePanelVisibility]
  )

  const toggle = useCallback(
    (key: SidebarViewSettingKey): Promise<void> => {
      const active = useAppSettingsStore.getState().settings
      const isActive = SIDEBAR_VIEWS.some((v) => v.settingKey === key && active[v.settingKey])
      return switchTo(isActive ? null : key)
    },
    [switchTo]
  )

  return { views: SIDEBAR_VIEWS, activeView, switchTo, toggle }
}
