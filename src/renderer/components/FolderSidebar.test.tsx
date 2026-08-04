import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { FolderSidebar } from './FolderSidebar'
import type { Folder } from '@/types/folder'

const { mockGetAvailableShells } = vi.hoisted(() => ({
  mockGetAvailableShells: vi.fn()
}))

vi.mock('@/lib/api', () => ({
  shellApi: {
    getAvailableShells: mockGetAvailableShells
  }
}))

vi.mock('@/lib/utils', async () => {
  const actual = await vi.importActual('@/lib/utils')
  return { ...actual }
})

// Setup mock data
beforeEach(() => {
  mockGetAvailableShells.mockReset()
  mockGetAvailableShells.mockResolvedValue({
    success: true,
    data: {
      default: { path: '/bin/bash', name: 'bash', displayName: 'Bash' },
      available: [
        { path: '/bin/bash', name: 'bash', displayName: 'Bash' },
        { path: '/usr/bin/zsh', name: 'zsh', displayName: 'Zsh' },
        { path: '/bin/sh', name: 'sh', displayName: 'Shell' }
      ]
    }
  })
})

const mockFolders: Folder[] = [
  { id: '1', name: 'Folder One', color: 'blue', gitBranch: 'main' },
  { id: '2', name: 'Folder Two', color: 'green', gitBranch: 'develop' }
]

const defaultProps = {
  folders: mockFolders,
  activeFolderId: '1',
  onSelectFolder: vi.fn(),
  onUpdateFolder: vi.fn(),
  onDeleteFolder: vi.fn(),
  onArchiveFolder: vi.fn(),
  onRestoreFolder: vi.fn(),
  onReorderFolders: vi.fn()
}

const renderWithRouter = (props = {}) => {
  return render(
    <MemoryRouter>
      <FolderSidebar {...defaultProps} {...props} />
    </MemoryRouter>
  )
}

describe('FolderSidebar Context Menu', () => {
  it('should open context menu on right-click', () => {
    renderWithRouter()

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)

    expect(screen.getByText('Rename')).toBeInTheDocument()
    expect(screen.getByText('Change Color')).toBeInTheDocument()
    expect(screen.getByText('Archive')).toBeInTheDocument()
    expect(screen.getByText('Delete')).toBeInTheDocument()
  })

  it('should close context menu on escape', async () => {
    renderWithRouter()

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)

    expect(screen.getByText('Rename')).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })

    await waitFor(() => {
      expect(screen.queryByText('Rename')).not.toBeInTheDocument()
    })
  })

  it('should start inline editing when Rename is clicked', async () => {
    renderWithRouter()

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)

    fireEvent.click(screen.getByText('Rename'))

    await waitFor(() => {
      const input = screen.getByRole('textbox')
      expect(input).toBeInTheDocument()
      expect(input).toHaveValue('Folder One')
    })
  })

  it('should save rename on Enter key', async () => {
    const onUpdateFolder = vi.fn()
    renderWithRouter({ onUpdateFolder })

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)
    fireEvent.click(screen.getByText('Rename'))

    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'New Folder Name' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onUpdateFolder).toHaveBeenCalledWith('1', { name: 'New Folder Name' })
  })

  it('should cancel rename on Escape key', async () => {
    const onUpdateFolder = vi.fn()
    renderWithRouter({ onUpdateFolder })

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)
    fireEvent.click(screen.getByText('Rename'))

    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'New Name' } })
    fireEvent.keyDown(input, { key: 'Escape' })

    await waitFor(() => {
      expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    })
    expect(onUpdateFolder).not.toHaveBeenCalled()
  })

  it('should call onArchiveFolder when Archive is clicked', () => {
    const onArchiveFolder = vi.fn()
    renderWithRouter({ onArchiveFolder })

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)
    fireEvent.click(screen.getByText('Archive'))

    expect(onArchiveFolder).toHaveBeenCalledWith('1')
  })

  it('should show delete confirmation dialog when Delete is clicked', async () => {
    renderWithRouter()

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)
    fireEvent.click(screen.getByText('Delete'))

    await waitFor(() => {
      expect(screen.getByText('Delete Folder')).toBeInTheDocument()
      expect(screen.getByText(/Are you sure you want to delete/)).toBeInTheDocument()
    })
  })

  it('should call onDeleteFolder when delete is confirmed', async () => {
    const onDeleteFolder = vi.fn()
    renderWithRouter({ onDeleteFolder })

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)
    fireEvent.click(screen.getByText('Delete'))

    await waitFor(() => {
      expect(screen.getByText('Delete Folder')).toBeInTheDocument()
    })

    // Click the Delete button in the confirmation dialog
    const confirmButtons = screen.getAllByText('Delete')
    const confirmButton = confirmButtons[confirmButtons.length - 1]
    fireEvent.click(confirmButton)

    expect(onDeleteFolder).toHaveBeenCalledWith('1')
  })

  it('should close delete dialog when cancelled', async () => {
    const onDeleteFolder = vi.fn()
    renderWithRouter({ onDeleteFolder })

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)
    fireEvent.click(screen.getByText('Delete'))

    await waitFor(() => {
      expect(screen.getByText('Delete Folder')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('Cancel'))

    await waitFor(() => {
      expect(screen.queryByText('Delete Folder')).not.toBeInTheDocument()
    })
    expect(onDeleteFolder).not.toHaveBeenCalled()
  })

  it('should open color picker when Change Color is clicked', async () => {
    renderWithRouter()

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)
    fireEvent.click(screen.getByText('Change Color'))

    await waitFor(() => {
      expect(screen.getByText('Select Color')).toBeInTheDocument()
    })
  })
})

describe('FolderSidebar', () => {
  it('should render folder list', () => {
    renderWithRouter()

    expect(screen.getByText('Folder One')).toBeInTheDocument()
    expect(screen.getByText('Folder Two')).toBeInTheDocument()
  })

  it('should render folder avatars with first letter', () => {
    renderWithRouter()

    const activeFoldersContainer = screen.getByTestId('active-folders-container')
    const avatars = within(activeFoldersContainer).getAllByTestId('folder-avatar-letter')
    const letters = avatars.map((avatar) => avatar.textContent)

    expect(letters).toStrictEqual(['F', 'F'])
  })

  it('should call onSelectFolder when folder is clicked', () => {
    const onSelectFolder = vi.fn()
    renderWithRouter({ onSelectFolder })

    fireEvent.click(screen.getByText('Folder Two'))

    expect(onSelectFolder).toHaveBeenCalledWith('2')
  })

  it('should show empty state when no folders', () => {
    renderWithRouter({ folders: [] })

    expect(screen.getByText('No folders yet')).toBeInTheDocument()
  })

  it('should not render removed navigation items', () => {
    renderWithRouter()

    // These items were removed from the sidebar
    expect(screen.queryByText('Workspace')).not.toBeInTheDocument()
    expect(screen.queryByText('Snapshots')).not.toBeInTheDocument()
    expect(screen.queryByText('Settings')).not.toBeInTheDocument()
    expect(screen.queryByText('Preferences')).not.toBeInTheDocument()
  })

  it('should not render removed action items', () => {
    renderWithRouter()

    // These actions were removed from the sidebar
    expect(screen.queryByText('Scan Directories')).not.toBeInTheDocument()
    expect(screen.queryByText('Import Config')).not.toBeInTheDocument()
  })

  it('should handle folder with empty name gracefully', () => {
    const foldersWithEmptyName: Folder[] = [
      { id: '1', name: '', color: 'blue', gitBranch: 'main' }
    ]
    renderWithRouter({ folders: foldersWithEmptyName })

    // Should show fallback character '?' for empty name
    const avatar = screen.getByTestId('folder-avatar-letter')
    expect(avatar).toHaveTextContent('?')
  })

  it('should extract first alphabetic character for emoji folder names', () => {
    const foldersWithEmoji: Folder[] = [
      { id: '1', name: '🚀Rocket', color: 'blue', gitBranch: 'main' }
    ]
    renderWithRouter({ folders: foldersWithEmoji })

    // Should extract 'R' from Rocket, not the emoji
    const avatar = screen.getByTestId('folder-avatar-letter')
    expect(avatar).toHaveTextContent('R')
  })

  it('should preserve emoji-only folder names in avatar fallback', () => {
    const foldersWithEmojiOnlyName: Folder[] = [
      { id: '1', name: '🚀', color: 'blue', gitBranch: 'main' }
    ]
    renderWithRouter({ folders: foldersWithEmojiOnlyName })

    // Should keep full emoji grapheme as fallback, not a surrogate fragment
    const avatar = screen.getByTestId('folder-avatar-letter')
    expect(avatar).toHaveTextContent('🚀')
  })
})

describe('FolderSidebar Archived Folders', () => {
  const foldersWithArchived: Folder[] = [
    { id: '1', name: 'Active Folder', color: 'blue', gitBranch: 'main' },
    { id: '2', name: 'Archived Folder', color: 'green', gitBranch: 'develop', isArchived: true }
  ]

  it('should show archived section toggle when there are archived folders', () => {
    renderWithRouter({ folders: foldersWithArchived })

    expect(screen.getByText(/Archived \(1\)/)).toBeInTheDocument()
  })

  it('should not show archived folders by default', () => {
    renderWithRouter({ folders: foldersWithArchived })

    expect(screen.getByText('Active Folder')).toBeInTheDocument()
    expect(screen.queryByText('Archived Folder')).not.toBeInTheDocument()
  })

  it('should show archived folders when toggle is clicked', async () => {
    renderWithRouter({ folders: foldersWithArchived })

    fireEvent.click(screen.getByText(/Archived \(1\)/))

    await waitFor(() => {
      expect(screen.getByText('Archived Folder')).toBeInTheDocument()
    })
  })

  it('should show Restore option in context menu for archived folders', async () => {
    renderWithRouter({ folders: foldersWithArchived })

    // Expand archived section
    fireEvent.click(screen.getByText(/Archived \(1\)/))

    await waitFor(() => {
      expect(screen.getByText('Archived Folder')).toBeInTheDocument()
    })

    // Right-click on archived folder
    fireEvent.contextMenu(screen.getByText('Archived Folder'))

    expect(screen.getByText('Restore')).toBeInTheDocument()
    expect(screen.queryByText('Rename')).not.toBeInTheDocument()
    expect(screen.queryByText('Archive')).not.toBeInTheDocument()
  })

  it('should call onRestoreFolder when Restore is clicked', async () => {
    const onRestoreFolder = vi.fn()
    renderWithRouter({ folders: foldersWithArchived, onRestoreFolder })

    // Expand archived section
    fireEvent.click(screen.getByText(/Archived \(1\)/))

    await waitFor(() => {
      expect(screen.getByText('Archived Folder')).toBeInTheDocument()
    })

    // Right-click on archived folder and click Restore
    fireEvent.contextMenu(screen.getByText('Archived Folder'))
    fireEvent.click(screen.getByText('Restore'))

    expect(onRestoreFolder).toHaveBeenCalledWith('2')
  })

  it('should not show archived section when there are no archived folders', () => {
    renderWithRouter({ folders: mockFolders })

    expect(screen.queryByText(/Archived/)).not.toBeInTheDocument()
  })
})

describe('FolderSidebar Default Shell Submenu', () => {
  it('should show Set Default Shell menu item with submenu', async () => {
    renderWithRouter()

    // Wait for shells to be fetched
    await waitFor(() => {
      expect(mockGetAvailableShells).toHaveBeenCalled()
    })

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)

    await waitFor(() => {
      expect(screen.getByText('Set Default Shell')).toBeInTheDocument()
    })
  })

  it('should call onUpdateFolder when shell is selected from submenu', async () => {
    const onUpdateFolder = vi.fn()
    renderWithRouter({ onUpdateFolder })

    // Wait for shells to be fetched
    await waitFor(() => {
      expect(mockGetAvailableShells).toHaveBeenCalled()
    })

    const folderItem = screen.getByText('Folder One')
    fireEvent.contextMenu(folderItem)

    // Hover over Set Default Shell to show submenu
    const shellMenuItem = await screen.findByText('Set Default Shell')
    fireEvent.mouseEnter(shellMenuItem.closest('div')!)

    // Click on Zsh in submenu
    await waitFor(() => {
      expect(screen.getByText('Zsh')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('Zsh'))

    expect(onUpdateFolder).toHaveBeenCalledWith('1', { defaultShell: '/usr/bin/zsh' })
  })
})
