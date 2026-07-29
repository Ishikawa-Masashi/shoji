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

export interface SidebarView {
  /** Stable id used for the title-bar switcher. */
  id: string
  /** The persisted visibility flag this view is stored under. */
  settingKey: SidebarViewSettingKey
  title: string
  icon: typeof FolderTree
  /** Render the view's content for the active project. */
  render: (project: SidebarViewProject) => React.ReactNode
}

/**
 * The tool views hosted in the left sidebar. The sidebar shows exactly one at a
 * time; the title-bar switcher flips between them. Adding a view is a single
 * entry here (plus its backing `*Visible` flag in AppSettings).
 */
export const SIDEBAR_VIEWS: SidebarView[] = [
  {
    id: 'explorer',
    settingKey: 'fileExplorerVisible',
    title: 'File Explorer',
    icon: FolderTree,
    render: () => <FileExplorer side="left" />
  },
  {
    id: 'filer',
    settingKey: 'filerVisible',
    title: 'Filer',
    icon: Columns2,
    render: (project) => <FilerSidebar filerId={project.id} side="left" />
  },
  {
    id: 'git',
    settingKey: 'gitVisible',
    title: 'Source Control',
    icon: GitBranch,
    render: (project) => <GitSidebar projectPath={project.path} side="left" />
  }
]
