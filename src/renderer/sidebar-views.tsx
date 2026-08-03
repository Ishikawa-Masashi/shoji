import { Columns2, FolderTree, GitBranch } from 'lucide-react'
import { FileExplorer } from '@/components/file-explorer/FileExplorer'
import { FilerSidebar } from '@/components/filer/FilerSidebar'
import { GitSidebar } from '@/components/git/GitSidebar'
import type { Project } from '@/types/project'

/** AppSettings visibility flags that back a switchable sidebar view. */
export type SidebarViewSettingKey = 'fileExplorerVisible' | 'filerVisible' | 'gitVisible'

/**
 * A project a sidebar view can render for. Every view is scoped to a directory
 * on disk, so the layout only mounts one once the active project has a path.
 */
export type SidebarViewProject = Project & { path: string }

/** Narrowing guard for the render condition in the layout. */
export function hasProjectPath(project: Project): project is SidebarViewProject {
  return typeof project.path === 'string' && project.path.length > 0
}

/**
 * How wide the sidebar is while a view is active. Width is tracked per view
 * rather than shared because the views want genuinely different room — the
 * dual-pane filer needs several times the explorer's — but the resize handle
 * and its persistence live in the shell, not in each view.
 */
export interface SidebarViewWidth {
  min: number
  max: number
  default: number
  /** localStorage key the shell persists this view's width under. */
  storageKey: string
}

export interface SidebarView {
  /** Stable id used for the activity bar. */
  id: string
  /** The persisted visibility flag this view is stored under. */
  settingKey: SidebarViewSettingKey
  /** DEFAULT_KEYBOARD_SHORTCUTS id that switches to this view. */
  shortcutId: string
  title: string
  icon: typeof FolderTree
  width: SidebarViewWidth
  /** Render the view's content for the active project. */
  render: (project: SidebarViewProject) => React.ReactNode
}

/**
 * The tool views hosted in the left sidebar. The sidebar shows exactly one at a
 * time; the activity bar flips between them. Adding a view is a single entry
 * here (plus its backing `*Visible` flag in AppSettings).
 */
export const SIDEBAR_VIEWS: SidebarView[] = [
  {
    id: 'explorer',
    settingKey: 'fileExplorerVisible',
    shortcutId: 'toggleFileExplorer',
    title: 'File Explorer',
    icon: FolderTree,
    width: { min: 220, max: 560, default: 280, storageKey: 'termul:file-explorer-width' },
    render: () => <FileExplorer />
  },
  {
    id: 'filer',
    settingKey: 'filerVisible',
    shortcutId: 'toggleFiler',
    title: 'Filer',
    icon: Columns2,
    width: { min: 280, max: 960, default: 320, storageKey: 'termul:filer-width' },
    render: (project) => <FilerSidebar filerId={project.id} />
  },
  {
    id: 'git',
    settingKey: 'gitVisible',
    shortcutId: 'toggleSourceControl',
    title: 'Source Control',
    icon: GitBranch,
    width: { min: 260, max: 720, default: 320, storageKey: 'termul:git-width' },
    render: (project) => <GitSidebar projectPath={project.path} />
  }
]
