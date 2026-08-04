import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { useProjectStore } from '@/stores/project-store'
import { PersistenceKeys } from '@shared/types/persistence.types'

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

const { useProjectsLoader } = await import('./use-projects-persistence')

const HOME = '/Users/someone'

beforeEach(() => {
  vi.clearAllMocks()
  useProjectStore.setState({ projects: [], activeProjectId: '' })
  mockGetHomeDirectory.mockResolvedValue({ success: true, data: HOME })
})

describe('useProjectsLoader', () => {
  it('starts a first run with the home directory as a project', async () => {
    // Nothing has ever been saved
    mockRead.mockResolvedValue({ success: false })

    renderHook(() => useProjectsLoader())

    await waitFor(() => expect(useProjectStore.getState().projects).toHaveLength(1))
    const [project] = useProjectStore.getState().projects
    expect(project.path).toBe(HOME)
    expect(useProjectStore.getState().activeProjectId).toBe(project.id)
  })

  it('saves the seeded project, so its id survives the next launch', async () => {
    mockRead.mockResolvedValue({ success: false })

    renderHook(() => useProjectsLoader())

    // Otherwise terminal layouts and snapshots keyed by the old id are orphaned
    await waitFor(() => expect(mockWrite).toHaveBeenCalled())
    expect(mockWrite).toHaveBeenCalledWith(
      PersistenceKeys.projects,
      expect.objectContaining({
        projects: [expect.objectContaining({ path: HOME, name: 'Home' })]
      })
    )
  })

  it('does not seed over saved projects', async () => {
    mockRead.mockResolvedValue({
      success: true,
      data: {
        projects: [{ id: 'p1', name: 'Work', color: 'green', path: '/work' }],
        activeProjectId: 'p1'
      }
    })

    renderHook(() => useProjectsLoader())

    await waitFor(() => expect(useProjectStore.getState().projects).toHaveLength(1))
    expect(useProjectStore.getState().projects[0].name).toBe('Work')
    expect(mockGetHomeDirectory).not.toHaveBeenCalled()
    expect(mockWrite).not.toHaveBeenCalled()
  })

  it('leaves an emptied project list empty', async () => {
    // Deleting the last project is a choice, not a state to undo
    mockRead.mockResolvedValue({
      success: true,
      data: { projects: [], activeProjectId: '' }
    })

    renderHook(() => useProjectsLoader())

    await waitFor(() => expect(mockRead).toHaveBeenCalled())
    expect(useProjectStore.getState().projects).toEqual([])
    expect(mockGetHomeDirectory).not.toHaveBeenCalled()
  })

  it('falls back to an empty list when the home directory is unavailable', async () => {
    mockRead.mockResolvedValue({ success: false })
    mockGetHomeDirectory.mockResolvedValue({ success: false, error: 'no home' })

    renderHook(() => useProjectsLoader())

    await waitFor(() => expect(mockGetHomeDirectory).toHaveBeenCalled())
    expect(useProjectStore.getState().projects).toEqual([])
    expect(mockWrite).not.toHaveBeenCalled()
  })
})
