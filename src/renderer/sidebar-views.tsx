import { FolderTree, GitBranch, Search } from 'lucide-react'
import { FileExplorer } from '@/components/file-explorer/FileExplorer'
import { FileSearch } from '@/components/file-search/FileSearch'
import { GitSidebar } from '@/components/git/GitSidebar'
import type { Folder } from '@/types/folder'
import type { SidebarViewId } from '@/types/settings'

/**
 * A folder a sidebar view can render for. Every view is scoped to a directory
 * on disk, so the layout only mounts one once the active folder has a path.
 */
export type SidebarViewFolder = Folder & { path: string }

/** Narrowing guard for the render condition in the layout. */
export function hasFolderPath(folder: Folder): folder is SidebarViewFolder {
  return typeof folder.path === 'string' && folder.path.length > 0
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
  /** Stable id, persisted as `sidebarView` and used by the activity bar. */
  id: SidebarViewId
  /** DEFAULT_KEYBOARD_SHORTCUTS id that switches to this view. */
  shortcutId: string
  title: string
  icon: typeof FolderTree
  width: SidebarViewWidth
  /** Render the view's content for the active folder. */
  render: (folder: SidebarViewFolder) => React.ReactNode
}

/**
 * The tool views hosted in the left sidebar. The sidebar shows exactly one at a
 * time; the activity bar flips between them. Adding a view is a single entry
 * here (plus its backing `*Visible` flag in AppSettings).
 */
export const SIDEBAR_VIEWS: SidebarView[] = [
  {
    id: 'explorer',
    shortcutId: 'toggleFileExplorer',
    title: 'File Explorer',
    icon: FolderTree,
    width: { min: 220, max: 560, default: 280, storageKey: 'shoji:file-explorer-width' },
    render: () => <FileExplorer />
  },
  {
    id: 'search',
    shortcutId: 'toggleSearch',
    title: 'Search',
    icon: Search,
    width: { min: 260, max: 720, default: 320, storageKey: 'shoji:file-search-width' },
    render: (folder) => <FileSearch folderPath={folder.path} />
  },
  {
    id: 'git',
    shortcutId: 'toggleSourceControl',
    title: 'Source Control',
    icon: GitBranch,
    width: { min: 260, max: 720, default: 320, storageKey: 'shoji:git-width' },
    render: (folder) => <GitSidebar folderPath={folder.path} />
  }
]
