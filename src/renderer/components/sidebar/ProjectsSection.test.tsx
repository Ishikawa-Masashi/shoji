import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ProjectsSection } from './ProjectsSection'
import type { Project } from '@/types/project'

vi.mock('@/stores/project-store', () => ({
  useProjects: () => projects,
  useActiveProjectId: () => '1',
  useProjectActions: () => ({
    selectProject: vi.fn(),
    updateProject: vi.fn(),
    deleteProject: vi.fn(),
    archiveProject: vi.fn(),
    restoreProject: vi.fn(),
    reorderProjects: vi.fn()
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

const { projects } = vi.hoisted(() => ({
  projects: [
    { id: '1', name: 'Project One', color: 'blue', gitBranch: 'main' },
    { id: '2', name: 'Project Two', color: 'green', gitBranch: 'develop' }
  ] as Project[]
}))

function renderSection() {
  const onNewProject = vi.fn()
  render(
    <MemoryRouter>
      <ProjectsSection onNewProject={onNewProject} />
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
        <ProjectsSection onNewProject={vi.fn()} />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByRole('button', { expanded: true }))
    unmount()

    renderSection()

    expect(screen.queryByText('Project One')).not.toBeInTheDocument()
  })
})
