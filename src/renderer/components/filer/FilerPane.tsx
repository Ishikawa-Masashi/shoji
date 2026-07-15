import { memo, useEffect, useRef } from 'react'
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso'
import { ArrowUp, ChevronDown, ChevronUp, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useFilerActions } from '@/stores/filer-store'
import { FilerRow } from './FilerRow'
import type { FilerPaneState, FilerSide, FilerSortKey } from '@/stores/filer-store'
import type { DirectoryEntry } from '@shared/types/filesystem.types'

interface FilerPaneProps {
  filerId: string
  side: FilerSide
  pane: FilerPaneState
  isActiveSide: boolean
  onOpenEntry: (entry: DirectoryEntry) => void
}

const SORT_COLUMNS: { key: FilerSortKey; label: string; className: string }[] = [
  { key: 'name', label: 'Name', className: 'flex-1 text-left pl-7' },
  { key: 'size', label: 'Size', className: 'w-20 text-right' },
  { key: 'modifiedAt', label: 'Modified', className: 'w-32 text-right' }
]

// Memoized so a mutation in one pane doesn't re-render its untouched sibling —
// only the mutated side receives a new `pane` object from the store.
export const FilerPane = memo(function FilerPane({
  filerId,
  side,
  pane,
  isActiveSide,
  onOpenEntry
}: FilerPaneProps): React.JSX.Element {
  const { setActiveSide, setCursor, setSort, navigateUp } = useFilerActions()
  const virtuosoRef = useRef<VirtuosoHandle>(null)

  // Keep the cursor row visible while navigating with the keyboard
  useEffect(() => {
    if (pane.entries.length === 0) return
    virtuosoRef.current?.scrollIntoView({ index: pane.cursorIndex })
  }, [pane.cursorIndex, pane.entries.length])

  const handleRowClick = (index: number): void => {
    setActiveSide(filerId, side)
    setCursor(filerId, side, index)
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
          onClick={() => void navigateUp(filerId, side)}
          className="h-5 w-5 flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors shrink-0"
          title="Go to parent directory (Backspace)"
          aria-label="Go to parent directory"
        >
          <ArrowUp size={12} />
        </button>
        <span className="truncate font-medium" dir="rtl" title={pane.cwd}>
          {pane.cwd}
        </span>
        {pane.loading && (
          <Loader2 size={11} className="animate-spin text-muted-foreground ml-auto shrink-0" />
        )}
      </div>

      {/* Column headers */}
      <div className="flex items-center h-6 px-2 border-b border-border bg-card/50 text-[10px] font-medium text-muted-foreground shrink-0">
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
            <span>{column.label}</span>
            {pane.sortKey === column.key &&
              (pane.sortOrder === 'asc' ? <ChevronUp size={10} /> : <ChevronDown size={10} />)}
          </button>
        ))}
      </div>

      {/* Entry list */}
      <div className="flex-1 min-h-0">
        {pane.error ? (
          <div className="p-3 text-xs text-destructive">{pane.error}</div>
        ) : pane.entries.length === 0 && !pane.loading ? (
          <div className="p-3 text-xs text-muted-foreground">Empty directory</div>
        ) : (
          <Virtuoso
            ref={virtuosoRef}
            data={pane.entries}
            itemContent={(index, entry) => (
              <FilerRow
                entry={entry}
                isCursor={index === pane.cursorIndex}
                isMarked={pane.markedPaths.has(entry.path)}
                isActivePane={isActiveSide}
                onClick={() => handleRowClick(index)}
                onDoubleClick={() => onOpenEntry(entry)}
              />
            )}
          />
        )}
      </div>

      {/* Status bar */}
      <div className="flex items-center h-5 px-2 border-t border-border bg-card/50 text-[10px] text-muted-foreground shrink-0">
        <span>{pane.entries.length} items</span>
        {pane.markedPaths.size > 0 && (
          <span className="ml-auto text-amber-500">{pane.markedPaths.size} marked</span>
        )}
      </div>
    </div>
  )
})
