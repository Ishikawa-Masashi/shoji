import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useSidebarView } from './use-sidebar-view'

const { mockUpdatePanelVisibility, settings } = vi.hoisted(() => ({
  mockUpdatePanelVisibility: vi.fn(() => Promise.resolve()),
  settings: {
    sidebarVisible: true,
    fileExplorerVisible: true,
    filerVisible: false,
    gitVisible: false
  }
}))

vi.mock('@/stores/app-settings-store', () => ({
  useAppSettings: () => settings,
  useAppSettingsStore: { getState: () => ({ settings }) }
}))

vi.mock('@/hooks/use-app-settings', () => ({
  useUpdatePanelVisibility: () => mockUpdatePanelVisibility
}))

function setSettings(next: Partial<typeof settings>): void {
  Object.assign(settings, next)
}

describe('useSidebarView', () => {
  beforeEach(() => {
    mockUpdatePanelVisibility.mockClear()
    setSettings({
      sidebarVisible: true,
      fileExplorerVisible: true,
      filerVisible: false,
      gitVisible: false
    })
  })

  it('reports the flagged view and whether the sidebar is open', () => {
    const { result } = renderHook(() => useSidebarView())

    expect(result.current.activeView.id).toBe('explorer')
    expect(result.current.isOpen).toBe(true)
  })

  it('falls back to the first view when no flag is set', () => {
    setSettings({ fileExplorerVisible: false })

    const { result } = renderHook(() => useSidebarView())

    // Persisted state from an older build can have every flag off; the sidebar
    // still needs something to show.
    expect(result.current.activeView.id).toBe('explorer')
  })

  it('collapses the sidebar when the showing view is selected again', async () => {
    const { result } = renderHook(() => useSidebarView())

    await result.current.selectView('fileExplorerVisible')

    expect(mockUpdatePanelVisibility).toHaveBeenCalledTimes(1)
    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', false)
  })

  it('switches to another view and opens the sidebar in one gesture', async () => {
    setSettings({ sidebarVisible: false })
    const { result } = renderHook(() => useSidebarView())

    await result.current.selectView('gitVisible')

    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('gitVisible', true)
    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('fileExplorerVisible', false)
    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', true)
  })

  it('reopens a collapsed sidebar on the view it was already showing', async () => {
    setSettings({ sidebarVisible: false })
    const { result } = renderHook(() => useSidebarView())

    await result.current.selectView('fileExplorerVisible')

    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', true)
  })

  it('leaves the current view alone when only toggling the sidebar', async () => {
    const { result } = renderHook(() => useSidebarView())

    await result.current.toggleSidebar()

    expect(mockUpdatePanelVisibility).toHaveBeenCalledTimes(1)
    expect(mockUpdatePanelVisibility).toHaveBeenCalledWith('sidebarVisible', false)
  })

  it('does not rewrite view flags that are already correct', async () => {
    const { result } = renderHook(() => useSidebarView())

    await result.current.switchTo('fileExplorerVisible')

    expect(mockUpdatePanelVisibility).not.toHaveBeenCalled()
  })
})
