import { useCallback } from 'react'
import { SIDEBAR_VIEWS } from '@/sidebar-views'
import type { SidebarView } from '@/sidebar-views'
import { useAppSettings, useAppSettingsStore } from '@/stores/app-settings-store'
import { useUpdateAppSetting, useUpdatePanelVisibility } from '@/hooks/use-app-settings'
import type { SidebarViewId } from '@/types/settings'

interface UseSidebarView {
  views: SidebarView[]
  /**
   * The view the sidebar shows while open. Remembered independently of whether
   * the sidebar is currently open, so reopening returns where the user left off.
   */
  activeView: SidebarView
  /** Whether the sidebar column is showing at all. */
  isOpen: boolean
  /** Show `id`, opening the sidebar if it was closed. */
  switchTo: (id: SidebarViewId) => Promise<void>
  /**
   * Activity-bar behaviour: clicking the view already showing closes the
   * sidebar, clicking any other one switches to it and opens the sidebar.
   */
  selectView: (id: SidebarViewId) => Promise<void>
  /** Open or close the sidebar without changing which view it shows. */
  toggleSidebar: () => Promise<void>
}

/**
 * Single-view sidebar switcher. Which view is showing is one setting rather
 * than a flag per view, so "none selected" and "two selected" are not
 * representable and switching costs a single settings write.
 */
export function useSidebarView(): UseSidebarView {
  const settings = useAppSettings()
  const updateAppSetting = useUpdateAppSetting()
  const updatePanelVisibility = useUpdatePanelVisibility()

  // Falls back to the first view so the sidebar always has something to show:
  // persisted state can name a view an older build had and this one does not.
  const activeView =
    SIDEBAR_VIEWS.find((view) => view.id === settings.sidebarView) ?? SIDEBAR_VIEWS[0]
  const isOpen = settings.sidebarVisible

  const switchTo = useCallback(
    async (id: SidebarViewId): Promise<void> => {
      const current = useAppSettingsStore.getState().settings
      await Promise.all([
        ...(current.sidebarView === id ? [] : [updateAppSetting('sidebarView', id)]),
        ...(current.sidebarVisible ? [] : [updatePanelVisibility('sidebarVisible', true)])
      ])
    },
    [updateAppSetting, updatePanelVisibility]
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
    (id: SidebarViewId): Promise<void> => {
      const current = useAppSettingsStore.getState().settings
      const isShowing = current.sidebarVisible && current.sidebarView === id
      return isShowing ? updatePanelVisibility('sidebarVisible', false) : switchTo(id)
    },
    [switchTo, updatePanelVisibility]
  )

  return { views: SIDEBAR_VIEWS, activeView, isOpen, switchTo, selectView, toggleSidebar }
}
