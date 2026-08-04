import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import { FolderSidebar } from '@/components/FolderSidebar'
import { usePersistedChoice } from '@/hooks/use-persisted-choice'
import {
  useActiveFolderId,
  useFolderActions,
  useFolders
} from '@/stores/folder-store'

const FOLDERS_SECTION_STORAGE_KEY = 'shoji:sidebar-folders-section'

interface FoldersSectionProps {
  /** Opening the new-folder modal is the layout's job, so it stays a prop. */
  onNewFolder: () => void
}

/**
 * The folder switcher, as a collapsible section at the top of the sidebar.
 *
 * It used to be a permanent 256px column of its own, which cost the same width
 * as the tool view beside it while usually holding a handful of entries. Here it
 * shares the sidebar's width and collapses to a single row when not in use.
 */
export function FoldersSection({
  onNewFolder
}: FoldersSectionProps): React.JSX.Element {
  const folders = useFolders()
  const activeFolderId = useActiveFolderId()
  const {
    selectFolder,
    updateFolder,
    deleteFolder,
    archiveFolder,
    restoreFolder,
    reorderFolders
  } = useFolderActions()
  const [state, setState] = usePersistedChoice(
    FOLDERS_SECTION_STORAGE_KEY,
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
          aria-controls="sidebar-folders-list"
        >
          {isExpanded ? (
            <ChevronDown size={13} className="mr-1 shrink-0" />
          ) : (
            <ChevronRight size={13} className="mr-1 shrink-0" />
          )}
          <span className="truncate">Folders</span>
        </button>
        <button
          type="button"
          onClick={onNewFolder}
          className="group h-6 w-6 inline-flex items-center justify-center rounded-md hover:bg-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          title="New Folder"
          aria-label="Create new folder"
          data-testid="header-new-folder"
        >
          <Plus size={14} className="text-muted-foreground group-hover:text-foreground" />
        </button>
      </div>

      {isExpanded && (
        // Capped so a long folder list cannot crowd out the tool view below
        <div id="sidebar-folders-list" className="max-h-56 overflow-y-auto">
          <FolderSidebar
            folders={folders}
            activeFolderId={activeFolderId}
            onSelectFolder={selectFolder}
            onUpdateFolder={updateFolder}
            onDeleteFolder={deleteFolder}
            onArchiveFolder={archiveFolder}
            onRestoreFolder={restoreFolder}
            onReorderFolders={reorderFolders}
          />
        </div>
      )}
    </div>
  )
}
