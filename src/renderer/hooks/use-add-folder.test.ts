import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useFolderStore } from '@/stores/folder-store'

const { mockSelectDirectory } = vi.hoisted(() => ({
  mockSelectDirectory: vi.fn()
}))

vi.mock('@/lib/api', () => ({
  dialogApi: { selectDirectory: mockSelectDirectory }
}))

const { useAddFolder } = await import('./use-add-folder')
const { useAppSettingsStore } = await import('@/stores/app-settings-store')

function addFolder() {
  return renderHook(() => useAddFolder()).result.current
}

beforeEach(() => {
  vi.clearAllMocks()
  useFolderStore.setState({ folders: [], activeFolderId: '' })
})

describe('useAddFolder', () => {
  it('adds the picked directory, named after it', async () => {
    mockSelectDirectory.mockResolvedValue({ success: true, data: '/Users/someone/Repos/shoji' })

    await addFolder()()

    const { folders, activeFolderId } = useFolderStore.getState()
    expect(folders).toHaveLength(1)
    expect(folders[0]).toMatchObject({ name: 'shoji', path: '/Users/someone/Repos/shoji' })
    expect(activeFolderId).toBe(folders[0].id)
  })

  it('uses the colour chosen in settings', async () => {
    useAppSettingsStore.setState((state) => ({
      settings: { ...state.settings, defaultFolderColor: 'purple' }
    }))
    mockSelectDirectory.mockResolvedValue({ success: true, data: '/work' })

    await addFolder()()

    expect(useFolderStore.getState().folders[0].color).toBe('purple')
  })

  it('adds nothing when the dialog is cancelled', async () => {
    // A cancelled picker reports success with no path
    mockSelectDirectory.mockResolvedValue({ success: true, data: null })

    await addFolder()()

    expect(useFolderStore.getState().folders).toEqual([])
  })

  it('adds nothing when the dialog fails', async () => {
    mockSelectDirectory.mockResolvedValue({ success: false, error: 'no dialog' })

    await addFolder()()

    expect(useFolderStore.getState().folders).toEqual([])
  })

  it('selects the folder already open for that directory instead of adding a second', async () => {
    const existing = useFolderStore.getState().addFolder('work', 'blue', '/work')
    useFolderStore.getState().addFolder('other', 'green', '/other')
    mockSelectDirectory.mockResolvedValue({ success: true, data: '/work' })

    await addFolder()()

    // Two entries for one path would be two names for the same thing
    expect(useFolderStore.getState().folders).toHaveLength(2)
    expect(useFolderStore.getState().activeFolderId).toBe(existing.id)
  })
})
