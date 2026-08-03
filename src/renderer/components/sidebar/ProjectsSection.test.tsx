import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ProjectsSection } from './ProjectsSection'
import type { Project } from '@/types/project'

vi.mock('@/lib/api', () => ({
  shellApi: {
    getAvailableShells: vi.fn().mockResolvedValue({
      success: true,
      data: { default: null, available: [] }
    })
  }
}))

const projects: Project[] = [
  { id: '1', name: 'Project One', color: 'blue', gitBranch: 'main' },
  { id: '2', name: 'Project Two', color: 'green', gitBranch: 'develop' }
]

function renderSection(overrides: Record<string, unknown> = {}) {
  const onNewProject = vi.fn()
  render(
    <MemoryRouter>
      <ProjectsSection
        projects={projects}
        activeProjectId="1"
        onSelectProject={vi.fn()}
        onNewProject={onNewProject}
        onUpdateProject={vi.fn()}
        onDeleteProject={vi.fn()}
        onArchiveProject={vi.fn()}
        onRestoreProject={vi.fn()}
        onReorderProjects={vi.fn()}
        {...overrides}
      />
    </MemoryRouter>
  )
  return { onNewProject }
}

describe('ProjectsSection', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('lists the projects when expanded', () => {
    renderSection()

    expect(screen.getByText('Project One')).toBeInTheDocument()
    expect(screen.getByText('Project Two')).toBeInTheDocument()
  })

  it('creates a project from the section header', () => {
    const { onNewProject } = renderSection()

    fireEvent.click(screen.getByTestId('header-new-project'))

    expect(onNewProject).toHaveBeenCalled()
  })

  it('collapses to a single row, freeing the sidebar for the tool view', () => {
    renderSection()

    fireEvent.click(screen.getByRole('button', { expanded: true }))

    expect(screen.queryByText('Project One')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { expanded: false })).toBeInTheDocument()
  })

  it('remembers the collapsed state across mounts', () => {
    const { unmount } = render(
      <MemoryRouter>
        <ProjectsSection
          projects={projects}
          activeProjectId="1"
          onSelectProject={vi.fn()}
          onNewProject={vi.fn()}
          onUpdateProject={vi.fn()}
          onDeleteProject={vi.fn()}
          onArchiveProject={vi.fn()}
          onRestoreProject={vi.fn()}
          onReorderProjects={vi.fn()}
        />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByRole('button', { expanded: true }))
    unmount()

    renderSection()

    expect(screen.queryByText('Project One')).not.toBeInTheDocument()
  })
})
