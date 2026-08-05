import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useFolderStore } from '@/stores/folder-store'
import { LEGACY_FOLDERS_KEY, PersistenceKeys } from '@shared/types/persistence.types'

const { mockRead, mockWrite, mockGetHomeDirectory } = vi.hoisted(() => ({
  mockRead: vi.fn(),
  mockWrite: vi.fn(() => Promise.resolve({ success: true })),
  mockGetHomeDirectory: vi.fn()
}))

vi.mock('@/lib/api', () => ({
  persistenceApi: {
    read: mockRead,
    write: mockWrite,
    writeDebounced: vi.fn(() => Promise.resolve({ success: true })),
    delete: vi.fn(() => Promise.resolve({ success: true }))
  },
  systemApi: { getHomeDirectory: mockGetHomeDirectory }
}))

const { useFoldersLoader } = await import('./use-folders-persistence')

const HOME = '/Users/someone'

beforeEach(() => {
  vi.clearAllMocks()
  useFolderStore.setState({ folders: [], activeFolderId: '' })
  mockGetHomeDirectory.mockResolvedValue({ success: true, data: HOME })
})

describe('useFoldersLoader', () => {
  it('reads what was saved when folders were called projects', async () => {
    mockRead.mockImplementation((key: string) =>
      key === LEGACY_FOLDERS_KEY
        ? Promise.resolve({
            success: true,
            data: {
              projects: [{ id: 'p1', name: 'Home', color: 'blue', path: HOME }],
              activeProjectId: 'p1'
            }
          })
        : Promise.resolve({ success: false })
    )

    renderHook(() => useFoldersLoader())

    // Renaming the concept must not lose the folders someone already had
    await waitFor(() => expect(useFolderStore.getState().folders).toHaveLength(1))
    expect(useFolderStore.getState().folders[0].path).toBe(HOME)
    expect(useFolderStore.getState().activeFolderId).toBe('p1')
  })

  it('writes migrated folders back under the current key', async () => {
    mockRead.mockImplementation((key: string) =>
      key === LEGACY_FOLDERS_KEY
        ? Promise.resolve({
            success: true,
            data: {
              projects: [{ id: 'p1', name: 'Home', color: 'blue', path: HOME }],
              activeProjectId: 'p1'
            }
          })
        : Promise.resolve({ success: false })
    )

    renderHook(() => useFoldersLoader())

    // Otherwise a user who never changes a folder pays a failed read plus the
    // legacy read on every start, forever
    await waitFor(() =>
      expect(mockWrite).toHaveBeenCalledWith(
        PersistenceKeys.folders,
        expect.objectContaining({ activeFolderId: 'p1' })
      )
    )
  })

  it('prefers the current key over the old one', async () => {
    mockRead.mockImplementation((key: string) =>
      key === PersistenceKeys.folders
        ? Promise.resolve({
            success: true,
            data: {
              folders: [{ id: 'f1', name: 'Current', color: 'green', path: '/now' }],
              activeFolderId: 'f1'
            }
          })
        : Promise.resolve({
            success: true,
            data: { projects: [{ id: 'p1', name: 'Stale', color: 'blue' }], activeProjectId: 'p1' }
          })
    )

    renderHook(() => useFoldersLoader())

    await waitFor(() => expect(useFolderStore.getState().folders).toHaveLength(1))
    expect(useFolderStore.getState().folders[0].name).toBe('Current')
  })

  it('starts a first run with the home directory as a folder', async () => {
    // Nothing has ever been saved
    mockRead.mockResolvedValue({ success: false })

    renderHook(() => useFoldersLoader())

    await waitFor(() => expect(useFolderStore.getState().folders).toHaveLength(1))
    const [folder] = useFolderStore.getState().folders
    expect(folder.path).toBe(HOME)
    expect(useFolderStore.getState().activeFolderId).toBe(folder.id)
  })

  it('saves the seeded folder, so its id survives the next launch', async () => {
    mockRead.mockResolvedValue({ success: false })

    renderHook(() => useFoldersLoader())

    // Otherwise terminal layouts and snapshots keyed by the old id are orphaned
    await waitFor(() => expect(mockWrite).toHaveBeenCalled())
    expect(mockWrite).toHaveBeenCalledWith(
      PersistenceKeys.folders,
      expect.objectContaining({
        folders: [expect.objectContaining({ path: HOME, name: 'Home' })]
      })
    )
  })

  it('does not seed over saved folders', async () => {
    mockRead.mockResolvedValue({
      success: true,
      data: {
        folders: [{ id: 'p1', name: 'Work', color: 'green', path: '/work' }],
        activeFolderId: 'p1'
      }
    })

    renderHook(() => useFoldersLoader())

    await waitFor(() => expect(useFolderStore.getState().folders).toHaveLength(1))
    expect(useFolderStore.getState().folders[0].name).toBe('Work')
    expect(mockGetHomeDirectory).not.toHaveBeenCalled()
    expect(mockWrite).not.toHaveBeenCalled()
  })

  it('leaves an emptied folder list empty', async () => {
    // Deleting the last folder is a choice, not a state to undo
    mockRead.mockResolvedValue({
      success: true,
      data: { folders: [], activeFolderId: '' }
    })

    renderHook(() => useFoldersLoader())

    await waitFor(() => expect(mockRead).toHaveBeenCalled())
    expect(useFolderStore.getState().folders).toEqual([])
    expect(mockGetHomeDirectory).not.toHaveBeenCalled()
  })

  it('falls back to an empty list when the home directory is unavailable', async () => {
    mockRead.mockResolvedValue({ success: false })
    mockGetHomeDirectory.mockResolvedValue({ success: false, error: 'no home' })

    renderHook(() => useFoldersLoader())

    await waitFor(() => expect(mockGetHomeDirectory).toHaveBeenCalled())
    expect(useFolderStore.getState().folders).toEqual([])
    expect(mockWrite).not.toHaveBeenCalled()
  })
})
