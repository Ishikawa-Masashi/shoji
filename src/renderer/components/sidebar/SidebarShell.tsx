import { usePanelResize } from '@/hooks/use-panel-resize'
import { ProjectsSection } from './ProjectsSection'
import type { SidebarView, SidebarViewProject } from '@/sidebar-views'
import type { Project } from '@/types/project'

interface SidebarShellProps {
  view: SidebarView
  project: SidebarViewProject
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
 * The one sidebar column. It owns the chrome every tool view used to carry its
 * own copy of — width, persistence and the drag handle — so switching views
 * only swaps the content below the projects section.
 *
 * Keyed by view id so a switch remounts the resize state against that view's
 * own bounds and storage key instead of carrying the previous view's width.
 */
export function SidebarShell(props: SidebarShellProps): React.JSX.Element {
  return <SidebarColumn key={props.view.id} {...props} />
}

function SidebarColumn({
  view,
  project,
  projects,
  activeProjectId,
  onSelectProject,
  onNewProject,
  onUpdateProject,
  onDeleteProject,
  onArchiveProject,
  onRestoreProject,
  onReorderProjects
}: SidebarShellProps): React.JSX.Element {
  const { width, handleResizeMouseDown, handleResizeKeyDown } = usePanelResize({
    side: 'left',
    storageKey: view.width.storageKey,
    minWidth: view.width.min,
    maxWidth: view.width.max,
    defaultWidth: view.width.default
  })

  return (
    <div
      id="sidebar-panel"
      className="relative flex flex-col flex-shrink-0 h-full mr-2 min-h-0"
      style={{ width }}
      data-testid="sidebar-panel"
    >
      <ProjectsSection
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={onSelectProject}
        onNewProject={onNewProject}
        onUpdateProject={onUpdateProject}
        onDeleteProject={onDeleteProject}
        onArchiveProject={onArchiveProject}
        onRestoreProject={onRestoreProject}
        onReorderProjects={onReorderProjects}
      />

      <div className="flex-1 min-h-0">{view.render(project)}</div>

      <button
        type="button"
        onMouseDown={handleResizeMouseDown}
        onKeyDown={handleResizeKeyDown}
        className="absolute right-0 top-0 h-full w-1 cursor-col-resize bg-transparent hover:bg-primary/20"
        title="Drag to resize sidebar"
        aria-label="Resize sidebar"
        role="separator"
        aria-controls="sidebar-panel"
        aria-valuenow={width}
        aria-valuemin={view.width.min}
        aria-valuemax={view.width.max}
      />
    </div>
  )
}
