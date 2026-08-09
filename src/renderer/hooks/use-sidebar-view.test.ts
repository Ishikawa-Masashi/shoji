import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useSidebarView } from './use-sidebar-view'

const { mockUpdatePanelVisibility, mockUpdateAppSetting, settings } = vi.hoisted(() => ({
  mockUpdatePanelVisibility: vi.fn(() => Promise.resolve()),
  mockUpdateAppSetting: vi.fn(() => Promise.resolve()),
  settings: {
    sidebarVisible: true,
    rightSidebarVisible: false,
    sidebarView: 'explorer' as const
  }
}))

vi.mock('@/stores/app-settings-store', () => ({
  useAppSettings: () => settings,
  useAppSettingsStore: { getState: () => ({ settings }) }
}))

vi.mock('@/hooks/use-app-settings', () => ({
  useUpdatePanelVisibility: () => mockUpdatePanelVisibility,
  useUpdateAppSetting: () => mockUpdateAppSetting
}))

function setSettings(next: Partial<typeof settings>): void {
  Object.assign(settings, next)
}

describe('useSidebarView', () => {
  beforeEach(() => {
    mockUpdatePanelVisibility.mockClear()
    mockUpdateAppSetting.mockClear()
    setSettings({ sidebarVisible: true, sidebarView: 'explorer' })
  })

  it('reports the flagged view and whether the sidebar is open', () => {
    const { result } = renderHook(() => useSidebarView())

    expect(result.current.activeView.id).toBe('explorer')
    expect(result.current.isOpen).toBe(true)
  })

  it('falls back to the first view when the stored one is unknown', () => {
    setSettings({ sidebarView: 'filer' as never })

    const { result } = renderHook(() => useSidebarView())

    // Persisted state can name a view an older build had; the sidebar still
    // needs something to show.
    expect(result.current.activeView.id).toBe('explorer')
  })

  it('collapses the sidebar when the showing view is selected again', async () => {
    const { result } = renderHook(() => useSidebarView())

    await result.current.selectView('explorer')

    expect(mockUpdatePanelVisibility).toHaveBeenCalledTimes(1)
    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', false)
  })

  it('switches to another view and opens the sidebar in one gesture', async () => {
    setSettings({ sidebarVisible: false })
    const { result } = renderHook(() => useSidebarView())

    await result.current.selectView('git')

    // One write for the view, one for opening — not one per registered view
    expect(mockUpdateAppSetting).toHaveBeenCalledWith('sidebarView', 'git')
    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', true)
  })

  it('reopens a collapsed sidebar on the view it was already showing', async () => {
    setSettings({ sidebarVisible: false })
    const { result } = renderHook(() => useSidebarView())

    await result.current.selectView('explorer')

    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', true)
  })

  it('leaves the current view alone when only toggling the sidebar', async () => {
    const { result } = renderHook(() => useSidebarView())

    await result.current.toggleSidebar()

    expect(mockUpdatePanelVisibility).toHaveBeenCalledTimes(1)
    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', false)
  })

  it('does not rewrite the view when it is already showing', async () => {
    const { result } = renderHook(() => useSidebarView())

    await result.current.switchTo('explorer')

    expect(mockUpdateAppSetting).not.toHaveBeenCalled()
    expect(mockUpdatePanelVisibility).not.toHaveBeenCalled()
  })

  it('switches to the search view', async () => {
    const { result } = renderHook(() => useSidebarView())

    await result.current.switchTo('search')

    expect(mockUpdateAppSetting).toHaveBeenCalledWith('sidebarView', 'search')
  })

  it('lists the search view between the explorer and source control', () => {
    const { result } = renderHook(() => useSidebarView())

    expect(result.current.views.map((view) => view.id)).toEqual([
      'explorer',
      'search',
      'git'
    ])
  })
})
