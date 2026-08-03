import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { ProjectSidebar } from '@/components/ProjectSidebar'
import { usePersistedChoice } from '@/hooks/use-persisted-choice'
import type { Project } from '@/types/project'

const PROJECTS_SECTION_STORAGE_KEY = 'termul:sidebar-projects-section'

interface ProjectsSectionProps {
  projects: Project[]
  activeProjectId: string
  onSelectProject: (id: string) => void
  onNewProject: () => void
  onUpdateProject: (id: string, updates: Partial<Project>) => void
  onDeleteProject: (id: string) => void
  onArchiveProject: (id: string) => void
  onRestoreProject: (id: string) => void
  onReorderProjects: (projectIds: string[]) => void
}

/**
 * The project switcher, as a collapsible section at the top of the sidebar.
 *
 * It used to be a permanent 256px column of its own, which cost the same width
 * as the tool view beside it while usually holding a handful of entries. Here it
 * shares the sidebar's width and collapses to a single row when not in use.
 */
export function ProjectsSection({
  projects,
  activeProjectId,
  onSelectProject,
  onNewProject,
  onUpdateProject,
  onDeleteProject,
  onArchiveProject,
  onRestoreProject,
  onReorderProjects
}: ProjectsSectionProps): React.JSX.Element {
  const [state, setState] = usePersistedChoice(
    PROJECTS_SECTION_STORAGE_KEY,
    ['expanded', 'collapsed'] as const,
    'expanded'
  )
  const isExpanded = state === 'expanded'

  return (
    <div className="flex flex-col shrink-0 border-b border-border">
      <div className="flex items-center h-8 pr-1 shrink-0">
        <button
          type="button"
          onClick={() => setState(isExpanded ? 'collapsed' : 'expanded')}
          className="flex-1 min-w-0 flex items-center h-full pl-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
          aria-expanded={isExpanded}
          aria-controls="sidebar-projects-list"
        >
          {isExpanded ? (
            <ChevronDown size={13} className="mr-1 shrink-0" />
          ) : (
            <ChevronRight size={13} className="mr-1 shrink-0" />
          )}
          <span className="truncate">Projects</span>
        </button>
        <button
          type="button"
          onClick={onNewProject}
          className="group h-6 w-6 inline-flex items-center justify-center rounded-md hover:bg-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          title="New Project"
          aria-label="Create new project"
          data-testid="header-new-project"
        >
          <Plus size={14} className="text-muted-foreground group-hover:text-foreground" />
        </button>
      </div>

      {isExpanded && (
        // Capped so a long project list cannot crowd out the tool view below
        <div id="sidebar-projects-list" className="max-h-56 overflow-y-auto">
          <ProjectSidebar
            projects={projects}
            activeProjectId={activeProjectId}
            onSelectProject={onSelectProject}
            onUpdateProject={onUpdateProject}
            onDeleteProject={onDeleteProject}
            onArchiveProject={onArchiveProject}
            onRestoreProject={onRestoreProject}
            onReorderProjects={onReorderProjects}
          />
        </div>
      )}
    </div>
  )
}
