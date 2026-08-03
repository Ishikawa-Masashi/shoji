import { useCallback } from 'react'
import { SIDEBAR_VIEWS } from '@/sidebar-views'
import type { SidebarView, SidebarViewSettingKey } from '@/sidebar-views'
import { useAppSettings, useAppSettingsStore } from '@/stores/app-settings-store'
import { useUpdatePanelVisibility } from '@/hooks/use-app-settings'

interface UseSidebarView {
  views: SidebarView[]
  /**
   * The view the sidebar shows while open. Always a view — which one is
   * remembered independently of whether the sidebar is currently open, so
   * reopening returns to where the user left off.
   */
  activeView: SidebarView
  /** Whether the sidebar column is showing at all. */
  isOpen: boolean
  /** Show `key`, opening the sidebar if it was closed. */
  switchTo: (key: SidebarViewSettingKey) => Promise<void>
  /**
   * Activity-bar behaviour: clicking the view already showing closes the
   * sidebar, clicking any other one switches to it and opens the sidebar.
   */
  selectView: (key: SidebarViewSettingKey) => Promise<void>
  /** Open or close the sidebar without changing which view it shows. */
  toggleSidebar: () => Promise<void>
}

/**
 * Single-view sidebar switcher. The registered views are mutually exclusive —
 * showing one hides the others — so the sidebar always displays at most one.
 */
export function useSidebarView(): UseSidebarView {
  const settings = useAppSettings()
  const updatePanelVisibility = useUpdatePanelVisibility()

  // Falls back to the first view so the sidebar always has something to show:
  // persisted state from an older build can have every flag off.
  const activeView =
    SIDEBAR_VIEWS.find((view) => settings[view.settingKey]) ?? SIDEBAR_VIEWS[0]
  const isOpen = settings.sidebarVisible

  const switchTo = useCallback(
    async (key: SidebarViewSettingKey): Promise<void> => {
      const current = useAppSettingsStore.getState().settings
      // Only write the flags that actually change.
      const viewWrites = SIDEBAR_VIEWS.filter(
        (view) => current[view.settingKey] !== (view.settingKey === key)
      ).map((view) => updatePanelVisibility(view.settingKey, view.settingKey === key))

      await Promise.all([
        ...viewWrites,
        ...(current.sidebarVisible ? [] : [updatePanelVisibility('sidebarVisible', true)])
      ])
    },
    [updatePanelVisibility]
  )

  const toggleSidebar = useCallback(
    (): Promise<void> =>
      updatePanelVisibility(
        'sidebarVisible',
        !useAppSettingsStore.getState().settings.sidebarVisible
      ),
    [updatePanelVisibility]
  )

  const selectView = useCallback(
    (key: SidebarViewSettingKey): Promise<void> => {
      const current = useAppSettingsStore.getState().settings
      const isShowing = current.sidebarVisible && current[key]
      return isShowing ? updatePanelVisibility('sidebarVisible', false) : switchTo(key)
    },
    [switchTo, updatePanelVisibility]
  )

  return { views: SIDEBAR_VIEWS, activeView, isOpen, switchTo, selectView, toggleSidebar }
}
