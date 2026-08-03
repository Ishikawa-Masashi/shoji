import { usePanelResize } from '@/hooks/use-panel-resize'
import { ProjectsSection } from './ProjectsSection'
import type { SidebarView, SidebarViewProject } from '@/sidebar-views'

interface SidebarShellProps {
  view: SidebarView
  project: SidebarViewProject
  onNewProject: () => void
}

/**
 * The one sidebar column. It owns the chrome every tool view used to carry its
 * own copy of — width, persistence and the drag handle — so switching views
 * only swaps the content below the projects section.
 *
 * Width is tracked per view (the dual-pane filer wanted several times the
 * explorer's), which `usePanelResize` handles by re-reading when the storage
 * key changes, so the projects list above survives a view switch untouched.
 */
export function SidebarShell({
  view,
  project,
  onNewProject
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
      <ProjectsSection onNewProject={onNewProject} />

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
