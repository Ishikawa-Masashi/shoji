import { Columns2, FolderTree } from 'lucide-react'
import { FileExplorer } from '@/components/file-explorer/FileExplorer'
import { FilerSidebar } from '@/components/filer/FilerSidebar'
import type { Project } from '@/types/project'

/** AppSettings visibility flags that back a switchable sidebar view. */
export type SidebarViewSettingKey = 'fileExplorerVisible' | 'filerVisible'

export interface SidebarView {
  /** Stable id used for the title-bar switcher. */
  id: string
  /** The persisted visibility flag this view is stored under. */
  settingKey: SidebarViewSettingKey
  title: string
  icon: typeof FolderTree
  /** Render the view's content for the active project. */
  render: (project: Project) => React.ReactNode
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
  }
]
