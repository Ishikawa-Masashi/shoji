import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso'
import { ChevronRight, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getFileIcon } from '@/components/file-explorer/file-icon-map'
import { basename } from '@/stores/filer-store'
import { filerRowStateClasses, formatFileSize, formatModifiedAt } from './filer-format'
import type { FilerPaneState } from '@/stores/filer-store'
import type { DirectoryEntry } from '@shared/types/filesystem.types'

interface FilerColumnViewProps {
  pane: FilerPaneState
  isActiveSide: boolean
  onOpenEntry: (entry: DirectoryEntry) => void
  /** Navigate the pane's cwd — used by the parent and preview columns */
  onNavigate: (path: string) => void
  onSetCursor: (index: number) => void
}

interface ColumnEntryRowProps {
  entry: DirectoryEntry
  isSelected: boolean
  /** Selection in the cursorable middle column of the focused pane is highlighted strongest */
  isStrongSelection: boolean
  isMarked: boolean
  onClick: () => void
  onDoubleClick: () => void
}

/**
 * A single row in a column. Deliberately narrower than FilerRow — columns split
 * the pane three ways, leaving no room for the size and modified columns.
 */
function ColumnEntryRow({
  entry,
  isSelected,
  isStrongSelection,
  isMarked,
  onClick,
  onDoubleClick
}: ColumnEntryRowProps): React.JSX.Element {
  const isDir = entry.type === 'directory'
  const Icon = getFileIcon(entry.extension, isDir, false)

  return (
    <div
      className={cn(
        'flex items-center h-6 pl-1 pr-0.5 cursor-pointer text-xs select-none transition-colors',
        filerRowStateClasses({ isSelected, isStrongSelection, isMarked })
      )}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      data-filer-row
    >
      <span className="w-2 flex-shrink-0 text-amber-500">{isMarked ? '*' : ''}</span>
      <Icon
        size={13}
        className={cn('flex-shrink-0 mr-1', isDir ? 'text-blue-400' : 'text-muted-foreground')}
      />
      <span className="flex-1 truncate">{entry.name}</span>
      {isDir && <ChevronRight size={11} className="flex-shrink-0 text-muted-foreground" />}
    </div>
  )
}

interface ColumnProps {
  label: string
  children: React.ReactNode
}

function Column({ label, children }: ColumnProps): React.JSX.Element {
  return (
    <div className="flex-1 min-w-0 flex flex-col border-r border-border last:border-r-0">
      <div className="h-5 shrink-0 px-1.5 flex items-center border-b border-border bg-card/50 text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
        <span className="truncate">{label}</span>
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </div>
  )
}

function EmptyColumn({ message }: { message: string }): React.JSX.Element {
  return <div className="p-2 text-[10px] text-muted-foreground">{message}</div>
}

interface NavColumnListProps {
  entries: DirectoryEntry[]
  /** Row to highlight, or -1 for none */
  selectedIndex?: number
  onNavigate: (path: string) => void
  onOpenEntry: (entry: DirectoryEntry) => void
}

/**
 * The parent and preview columns: a plain listing that navigates on click.
 * Neither carries the cursor or marks — those belong to the middle column.
 */
function NavColumnList({
  entries,
  selectedIndex = -1,
  onNavigate,
  onOpenEntry
}: NavColumnListProps): React.JSX.Element {
  return (
    <Virtuoso
      data={entries}
      initialTopMostItemIndex={Math.max(0, selectedIndex)}
      itemContent={(index, entry) => (
        <ColumnEntryRow
          entry={entry}
          isSelected={index === selectedIndex}
          isStrongSelection={false}
          isMarked={false}
          // A single click is enough to walk into a directory; files need the
          // double click so a click-through cannot open an editor tab by accident
          onClick={() => {
            if (entry.type === 'directory') onNavigate(entry.path)
          }}
          onDoubleClick={() => {
            if (entry.type !== 'directory') onOpenEntry(entry)
          }}
        />
      )}
    />
  )
}

/** Contents of the rightmost column, which tracks whatever the cursor is on */
function PreviewColumnBody({
  pane,
  cursorEntry,
  onNavigate,
  onOpenEntry
}: {
  pane: FilerPaneState
  cursorEntry: DirectoryEntry | undefined
  onNavigate: (path: string) => void
  onOpenEntry: (entry: DirectoryEntry) => void
}): React.JSX.Element {
  const { t } = useTranslation('filer')
  if (!cursorEntry) return <EmptyColumn message={t('nothingSelected')} />
  if (cursorEntry.type === 'file') return <FilePreview entry={cursorEntry} />

  // Covers both the in-flight read and the debounce window before it starts,
  // so a stale listing is never shown under a new heading
  if (pane.previewPath !== cursorEntry.path) {
    return (
      <div className="p-2 flex items-center gap-1.5 text-[10px] text-muted-foreground">
        <Loader2 size={11} className="animate-spin" />
        {t('loading')}
      </div>
    )
  }

  if (pane.previewEntries === null) return <EmptyColumn message={t('cannotReadDirectory')} />
  if (pane.previewEntries.length === 0) return <EmptyColumn message={t('empty')} />

  return (
    <NavColumnList
      entries={pane.previewEntries}
      onNavigate={onNavigate}
      onOpenEntry={onOpenEntry}
    />
  )
}

/** Metadata card shown in the preview column when the cursor sits on a file */
function FilePreview({ entry }: { entry: DirectoryEntry }): React.JSX.Element {
  const Icon = getFileIcon(entry.extension, false, false)
  return (
    <div className="p-2 flex flex-col items-center gap-1.5 text-center">
      <Icon size={28} className="text-muted-foreground" />
      <span className="text-xs break-all">{entry.name}</span>
      <span className="text-[10px] text-muted-foreground tabular-nums">
        {formatFileSize(entry.size)}
      </span>
      <span className="text-[10px] text-muted-foreground tabular-nums">
        {formatModifiedAt(entry.modifiedAt)}
      </span>
    </div>
  )
}

/**
 * Finder-style three column browser: the cwd's parent, the cwd itself, and the
 * contents (or metadata) of whatever the cursor is on. Only the middle column
 * carries the cursor and marks — the outer two are navigation aids.
 */
export function FilerColumnView({
  pane,
  isActiveSide,
  onOpenEntry,
  onNavigate,
  onSetCursor
}: FilerColumnViewProps): React.JSX.Element {
  const { t } = useTranslation('filer')
  const currentRef = useRef<VirtuosoHandle>(null)

  const cursorEntry = pane.entries[pane.cursorIndex]
  const parentSelectedIndex = useMemo(
    () => pane.parentEntries.findIndex((entry) => entry.path === pane.cwd),
    [pane.parentEntries, pane.cwd]
  )

  // Keep the cursor row visible while navigating with the keyboard
  useEffect(() => {
    if (pane.entries.length === 0) return
    currentRef.current?.scrollIntoView({ index: pane.cursorIndex })
  }, [pane.cursorIndex, pane.entries.length])

  return (
    <div className="h-full flex">
      <Column label={pane.parentPath === null ? '/' : basename(pane.parentPath)}>
        {pane.parentPath === null ? (
          <EmptyColumn message={t('atRoot')} />
        ) : pane.parentEntries.length === 0 ? (
          <EmptyColumn message={t('empty')} />
        ) : (
          <NavColumnList
            entries={pane.parentEntries}
            selectedIndex={parentSelectedIndex}
            onNavigate={onNavigate}
            onOpenEntry={onOpenEntry}
          />
        )}
      </Column>

      <Column label={basename(pane.cwd)}>
        {pane.error ? (
          <div className="p-2 text-[10px] text-destructive">{pane.error}</div>
        ) : pane.entries.length === 0 && !pane.loading ? (
          <EmptyColumn message={t('emptyDirectory')} />
        ) : (
          <Virtuoso
            ref={currentRef}
            data={pane.entries}
            itemContent={(index, entry) => (
              <ColumnEntryRow
                entry={entry}
                isSelected={index === pane.cursorIndex}
                isStrongSelection={isActiveSide}
                isMarked={pane.markedPaths.has(entry.path)}
                onClick={() => onSetCursor(index)}
                onDoubleClick={() => onOpenEntry(entry)}
              />
            )}
          />
        )}
      </Column>

      <Column label={cursorEntry ? cursorEntry.name : t('preview')}>
        <PreviewColumnBody
          pane={pane}
          cursorEntry={cursorEntry}
          onNavigate={onNavigate}
          onOpenEntry={onOpenEntry}
        />
      </Column>
    </div>
  )
}
