import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { FoldersSection } from './FoldersSection'
import type { Folder } from '@/types/folder'

vi.mock('@/stores/folder-store', () => ({
  useFolders: () => folders,
  useActiveFolderId: () => '1',
  useFolderActions: () => ({
    selectFolder: vi.fn(),
    updateFolder: vi.fn(),
    deleteFolder: vi.fn(),
    archiveFolder: vi.fn(),
    restoreFolder: vi.fn(),
    reorderFolders: vi.fn()
  })
}))

vi.mock('@/lib/api', () => ({
  shellApi: {
    getAvailableShells: vi.fn().mockResolvedValue({
      success: true,
      data: { default: null, available: [] }
    })
  }
}))

const { folders } = vi.hoisted(() => ({
  folders: [
    { id: '1', name: 'Folder One', color: 'blue', gitBranch: 'main' },
    { id: '2', name: 'Folder Two', color: 'green', gitBranch: 'develop' }
  ] as Folder[]
}))

function renderSection() {
  const onNewFolder = vi.fn()
  render(
    <MemoryRouter>
      <FoldersSection onNewFolder={onNewFolder} />
    </MemoryRouter>
  )
  return { onNewFolder }
}

describe('FoldersSection', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('lists the folders when expanded', () => {
    renderSection()

    expect(screen.getByText('Folder One')).toBeInTheDocument()
    expect(screen.getByText('Folder Two')).toBeInTheDocument()
  })

  it('creates a folder from the section header', () => {
    const { onNewFolder } = renderSection()

    fireEvent.click(screen.getByTestId('header-new-folder'))

    expect(onNewFolder).toHaveBeenCalled()
  })

  it('collapses to a single row, freeing the sidebar for the tool view', () => {
    renderSection()

    fireEvent.click(screen.getByRole('button', { expanded: true }))

    expect(screen.queryByText('Folder One')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { expanded: false })).toBeInTheDocument()
  })

  it('remembers the collapsed state across mounts', () => {
    const { unmount } = render(
      <MemoryRouter>
        <FoldersSection onNewFolder={vi.fn()} />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByRole('button', { expanded: true }))
    unmount()

    renderSection()

    expect(screen.queryByText('Folder One')).not.toBeInTheDocument()
  })
})
