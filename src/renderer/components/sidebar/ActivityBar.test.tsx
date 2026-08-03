import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { FolderTree, GitBranch } from 'lucide-react'
import { ActivityBar } from './ActivityBar'
import type { SidebarView } from '@/sidebar-views'

const views: SidebarView[] = [
  {
    id: 'explorer',
    settingKey: 'fileExplorerVisible',
    shortcutId: 'toggleFileExplorer',
    title: 'File Explorer',
    icon: FolderTree,
    width: { min: 220, max: 560, default: 280, storageKey: 'test:explorer' },
    render: () => <div />
  },
  {
    id: 'git',
    settingKey: 'gitVisible',
    shortcutId: 'toggleSourceControl',
    title: 'Source Control',
    icon: GitBranch,
    width: { min: 260, max: 720, default: 320, storageKey: 'test:git' },
    render: () => <div />
  }
]

function renderActivityBar(overrides: Partial<React.ComponentProps<typeof ActivityBar>> = {}) {
  const onSelectView = vi.fn()
  render(
    <ActivityBar
      views={views}
      activeViewKey="fileExplorerVisible"
      onSelectView={onSelectView}
      getShortcutLabel={(id) => (id === 'toggleSourceControl' ? 'Ctrl+Shift+G' : undefined)}
      {...overrides}
    />
  )
  return { onSelectView }
}

describe('ActivityBar', () => {
  it('renders one button per registered view', () => {
    renderActivityBar()

    expect(screen.getByTestId('activity-bar-explorer')).toBeInTheDocument()
    expect(screen.getByTestId('activity-bar-git')).toBeInTheDocument()
  })

  it('marks the showing view as pressed and offers to hide it', () => {
    renderActivityBar()

    expect(screen.getByRole('button', { name: 'Hide File Explorer' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: 'Show Source Control' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
  })

  it('reports the clicked view by its settings key', () => {
    const { onSelectView } = renderActivityBar()

    fireEvent.click(screen.getByTestId('activity-bar-git'))

    expect(onSelectView).toHaveBeenCalledWith('gitVisible')
  })

  it('surfaces the shortcut in the tooltip so it is discoverable in place', () => {
    renderActivityBar()

    expect(screen.getByTestId('activity-bar-git')).toHaveAttribute(
      'title',
      'Source Control (Ctrl+Shift+G)'
    )
    // A view with no bound key still names itself
    expect(screen.getByTestId('activity-bar-explorer')).toHaveAttribute(
      'title',
      'File Explorer'
    )
  })

  it('shows nothing as pressed while the sidebar is collapsed', () => {
    renderActivityBar({ activeViewKey: null })

    expect(screen.getByRole('button', { name: 'Show File Explorer' })).toHaveAttribute(
      'aria-pressed',
      'false'
    )
  })
})
