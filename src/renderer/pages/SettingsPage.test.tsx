import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import SettingsPage from './SettingsPage'

const { mockNavigate } = vi.hoisted(() => ({ mockNavigate: vi.fn() }))

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom')
  return { ...actual, useNavigate: () => mockNavigate }
})

vi.mock('react-i18next', () => ({
  // i18next returns the key itself when a string is missing; the page detects
  // that and shows its English fallback, which is what these assertions see.
  useTranslation: () => ({ t: (key: string) => key })
}))

vi.mock('@/stores/project-store', () => ({
  useActiveProject: () => ({ id: '1', name: 'Termul', color: 'blue', path: '/repo' })
}))

vi.mock('./ProjectSettings', () => ({
  default: ({ activeSection }: { activeSection: string | null }) =>
    activeSection ? <div data-testid="project-settings">{activeSection}</div> : null
}))

vi.mock('./AppPreferences', () => ({
  default: ({ activeSection }: { activeSection: string | null }) =>
    activeSection ? <div data-testid="app-preferences">{activeSection}</div> : null
}))

function renderSettings(initialEntry = '/settings') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('SettingsPage', () => {
  it('groups every category under an explicit scope', () => {
    renderSettings()

    // The scope is what the old "Settings" / "Preferences" names could not say
    expect(screen.getByText('Project')).toBeInTheDocument()
    expect(screen.getByText('Application')).toBeInTheDocument()
    expect(screen.getByTestId('settings-category-general')).toBeInTheDocument()
    expect(screen.getByTestId('settings-category-shortcuts')).toBeInTheDocument()
  })

  it('opens on the project general section by default', () => {
    renderSettings()

    expect(screen.getByTestId('project-settings')).toHaveTextContent('general')
    expect(screen.queryByTestId('app-preferences')).not.toBeInTheDocument()
  })

  it('opens the category named by the query param', () => {
    renderSettings('/settings?category=shortcuts')

    expect(screen.getByTestId('app-preferences')).toHaveTextContent('shortcuts')
    expect(screen.queryByTestId('project-settings')).not.toBeInTheDocument()
  })

  it('falls back to the default category for an unknown one', () => {
    renderSettings('/settings?category=nope')

    expect(screen.getByTestId('project-settings')).toHaveTextContent('general')
  })

  it('switches scope from the same nav, without changing screens', () => {
    renderSettings()

    fireEvent.click(screen.getByTestId('settings-category-updates'))

    expect(screen.getByTestId('app-preferences')).toHaveTextContent('updates')
    expect(screen.getByTestId('settings-category-updates')).toHaveAttribute(
      'aria-current',
      'page'
    )
  })

  it('closes straight to the workspace when nothing is unsaved', () => {
    renderSettings()

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    expect(mockNavigate).toHaveBeenCalledWith('/')
  })
})
