import { memo, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Columns3,
  List,
  ListTree,
  Loader2
} from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  canGoBack,
  canGoForward,
  getVisibleRows,
  nextViewMode,
  useFilerActions
} from '@/stores/filer-store'
import { FilerRow } from './FilerRow'
import { FilerColumnView } from './FilerColumnView'
import type {
  FilerPaneState,
  FilerSide,
  FilerSortKey,
  FilerViewMode
} from '@/stores/filer-store'
import type { DirectoryEntry } from '@shared/types/filesystem.types'

interface FilerPaneProps {
  filerId: string
  side: FilerSide
  pane: FilerPaneState
  isActiveSide: boolean
  /** `preview` opens the file provisionally, as a replaceable tab */
  onOpenEntry: (entry: DirectoryEntry, preview?: boolean) => void
}

const SORT_COLUMNS: { key: FilerSortKey; labelKey: string; className: string }[] = [
  { key: 'name', labelKey: 'columns.name', className: 'flex-1 text-left pl-7' },
  { key: 'size', labelKey: 'columns.size', className: 'w-20 text-right' },
  { key: 'modifiedAt', labelKey: 'columns.modified', className: 'w-32 text-right' }
]

const VIEW_MODE_ICONS: Record<FilerViewMode, typeof List> = {
  list: List,
  tree: ListTree,
  column: Columns3
}

const VIEW_MODE_TITLE_KEYS: Record<FilerViewMode, string> = {
  list: 'viewMode.toList',
  tree: 'viewMode.toTree',
  column: 'viewMode.toColumn'
}

/** Debounce before previewing the cursor's directory, so held arrow keys don't
 *  fire a directory read per row. */
const PREVIEW_DEBOUNCE_MS = 80

const PATH_BAR_BUTTON_CLASS =
  'h-5 w-5 flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors shrink-0 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted-foreground disabled:cursor-default'

// Memoized so a mutation in one pane doesn't re-render its untouched sibling —
// only the mutated side receives a new `pane` object from the store.
export const FilerPane = memo(function FilerPane({
  filerId,
  side,
  pane,
  isActiveSide,
  onOpenEntry
}: FilerPaneProps): React.JSX.Element {
  const { t } = useTranslation('filer')
  const {
    setActiveSide,
    setCursor,
    setSort,
    navigateTo,
    navigateUp,
    goBack,
    goForward,
    toggleViewMode,
    toggleTreeDir,
    syncColumns
  } = useFilerActions()
  const virtuosoRef = useRef<VirtuosoHandle>(null)

  const isTreeView = pane.viewMode === 'tree'
  const isColumnView = pane.viewMode === 'column'
  // Keyed on what actually shapes the rows — the pane object itself gets a new
  // identity on every cursor move, which would defeat the memo entirely
  const visibleRows = useMemo(
    () => getVisibleRows(pane),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pane.viewMode, pane.entries, pane.expandedDirs, pane.treeContents]
  )

  // Keep the cursor row visible while navigating with the keyboard.
  // Column view scrolls its own middle column instead.
  useEffect(() => {
    if (isColumnView || visibleRows.length === 0) return
    virtuosoRef.current?.scrollIntoView({ index: pane.cursorIndex })
  }, [isColumnView, pane.cursorIndex, visibleRows.length])

  // Column view derives its outer two columns from the cwd and the cursor,
  // so re-sync whenever either moves
  const cursorPath = visibleRows[pane.cursorIndex]?.entry.path
  useEffect(() => {
    if (!isColumnView) return
    const timer = setTimeout(() => void syncColumns(filerId, side), PREVIEW_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [isColumnView, pane.cwd, cursorPath, filerId, side, syncColumns])

  const nextMode = nextViewMode(pane.viewMode)
  const NextModeIcon = VIEW_MODE_ICONS[nextMode]

  const handleRowClick = (index: number): void => {
    setActiveSide(filerId, side)
    setCursor(filerId, side, index)
    // Selecting a file also previews it, the way an explorer does
    const entry = visibleRows[index]?.entry
    if (entry?.type === 'file') onOpenEntry(entry, true)
  }

  const handleRowDoubleClick = (entry: DirectoryEntry): void => {
    // Tree view expands directories in place instead of navigating into them
    if (isTreeView && entry.type === 'directory') {
      void toggleTreeDir(filerId, side, entry.path)
      return
    }
    onOpenEntry(entry)
  }

  return (
    <div
      className={cn(
        'flex flex-col h-full min-w-0 border rounded-sm overflow-hidden',
        isActiveSide ? 'border-primary/50' : 'border-border'
      )}
      onMouseDown={() => setActiveSide(filerId, side)}
    >
      {/* Path bar */}
      <div
        className={cn(
          'flex items-center gap-1 h-7 px-2 border-b border-border text-xs shrink-0',
          isActiveSide ? 'bg-primary/10' : 'bg-card'
        )}
      >
        <button
          onClick={() => void goBack(filerId, side)}
          disabled={!canGoBack(pane)}
          className={PATH_BAR_BUTTON_CLASS}
          title={t('history.back')}
          aria-label={t('history.backAria')}
        >
          <ArrowLeft size={12} />
        </button>
        <button
          onClick={() => void goForward(filerId, side)}
          disabled={!canGoForward(pane)}
          className={PATH_BAR_BUTTON_CLASS}
          title={t('history.forward')}
          aria-label={t('history.forwardAria')}
        >
          <ArrowRight size={12} />
        </button>
        <button
          onClick={() => void navigateUp(filerId, side)}
          className={PATH_BAR_BUTTON_CLASS}
          title={t('parentDirectory')}
          aria-label={t('parentDirectoryAria')}
        >
          <ArrowUp size={12} />
        </button>
        <button
          onClick={() => toggleViewMode(filerId, side)}
          className={PATH_BAR_BUTTON_CLASS}
          title={t(VIEW_MODE_TITLE_KEYS[nextMode])}
          aria-label={t(VIEW_MODE_TITLE_KEYS[nextMode])}
        >
          <NextModeIcon size={12} />
        </button>
        <span className="truncate font-medium" dir="rtl" title={pane.cwd}>
          {pane.cwd}
        </span>
        {pane.loading && (
          <Loader2 size={11} className="animate-spin text-muted-foreground ml-auto shrink-0" />
        )}
      </div>

      {/* Sort headers — column view has no room for the size/modified columns
          and labels its three columns by directory name instead */}
      <div
        className={cn(
          'flex items-center h-6 px-2 border-b border-border bg-card/50 text-[10px] font-medium text-muted-foreground shrink-0',
          isColumnView && 'hidden'
        )}
      >
        {SORT_COLUMNS.map((column) => (
          <button
            key={column.key}
            onClick={() => setSort(filerId, side, column.key)}
            className={cn(
              'flex items-center gap-0.5 hover:text-foreground transition-colors',
              column.className,
              column.key !== 'name' && 'justify-end'
            )}
          >
            <span>{t(column.labelKey)}</span>
            {pane.sortKey === column.key &&
              (pane.sortOrder === 'asc' ? <ChevronUp size={10} /> : <ChevronDown size={10} />)}
          </button>
        ))}
      </div>

      {/* Entry list */}
      <div className="flex-1 min-h-0">
        {isColumnView ? (
          <FilerColumnView
            pane={pane}
            isActiveSide={isActiveSide}
            onOpenEntry={onOpenEntry}
            onNavigate={(path) => {
              setActiveSide(filerId, side)
              void navigateTo(filerId, side, path)
            }}
            onSetCursor={handleRowClick}
          />
        ) : pane.error ? (
          <div className="p-3 text-xs text-destructive">{pane.error}</div>
        ) : visibleRows.length === 0 && !pane.loading ? (
          <div className="p-3 text-xs text-muted-foreground">{t('emptyDirectory')}</div>
        ) : (
          <Virtuoso
            ref={virtuosoRef}
            data={visibleRows}
            itemContent={(index, row) => (
              <FilerRow
                entry={row.entry}
                depth={row.depth}
                showTwistie={isTreeView}
                isExpanded={pane.expandedDirs.has(row.entry.path)}
                isCursor={index === pane.cursorIndex}
                isMarked={pane.markedPaths.has(row.entry.path)}
                isActivePane={isActiveSide}
                onClick={() => handleRowClick(index)}
                onDoubleClick={() => handleRowDoubleClick(row.entry)}
                onToggleExpand={() => void toggleTreeDir(filerId, side, row.entry.path)}
              />
            )}
          />
        )}
      </div>

      {/* Status bar */}
      <div className="flex items-center h-5 px-2 border-t border-border bg-card/50 text-[10px] text-muted-foreground shrink-0">
        <span>{t('itemCount', { count: visibleRows.length })}</span>
        {pane.markedPaths.size > 0 && (
          <span className="ml-auto text-amber-500">
            {t('markedCount', { count: pane.markedPaths.size })}
          </span>
        )}
      </div>
    </div>
  )
})
