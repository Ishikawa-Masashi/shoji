import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getFileIcon } from '@/components/file-explorer/file-icon-map'
import { formatFileSize, formatModifiedAt } from './filer-format'
import type { DirectoryEntry } from '@shared/types/filesystem.types'

interface FilerRowProps {
  entry: DirectoryEntry
  /** Tree depth — 0 in list view, nesting level in tree view */
  depth: number
  /** Tree view: render an expand/collapse chevron for directories */
  showTwistie: boolean
  isExpanded: boolean
  isCursor: boolean
  isMarked: boolean
  isActivePane: boolean
  onClick: () => void
  onDoubleClick: () => void
  onToggleExpand: () => void
}

export function FilerRow({
  entry,
  depth,
  showTwistie,
  isExpanded,
  isCursor,
  isMarked,
  isActivePane,
  onClick,
  onDoubleClick,
  onToggleExpand
}: FilerRowProps): React.JSX.Element {
  const isDir = entry.type === 'directory'
  const Icon = getFileIcon(entry.extension, isDir, isExpanded)

  return (
    <div
      className={cn(
        'flex items-center h-6 px-2 cursor-pointer text-xs select-none transition-colors',
        isCursor && isActivePane && 'bg-accent text-accent-foreground',
        isCursor && !isActivePane && 'bg-secondary/70',
        !isCursor && 'hover:bg-secondary/40',
        isMarked && 'text-amber-500'
      )}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      data-filer-row
    >
      <span className="w-3 flex-shrink-0 text-amber-500">{isMarked ? '*' : ''}</span>
      {depth > 0 && <span className="flex-shrink-0" style={{ width: depth * 14 }} />}
      {showTwistie ? (
        <span
          className="w-4 flex-shrink-0 flex items-center justify-center"
          onClick={(e) => {
            if (!isDir) return
            e.stopPropagation()
            onToggleExpand()
          }}
        >
          {isDir && (
            <ChevronRight
              size={11}
              className={cn(
                'text-muted-foreground transition-transform',
                isExpanded && 'rotate-90'
              )}
            />
          )}
        </span>
      ) : null}
      <Icon
        size={13}
        className={cn('flex-shrink-0 mr-1.5', isDir ? 'text-blue-400' : 'text-muted-foreground')}
      />
      <span className={cn('flex-1 truncate', isDir && !isMarked && 'text-foreground')}>
        {entry.name}
      </span>
      <span className="w-20 flex-shrink-0 text-right text-muted-foreground tabular-nums">
        {isDir ? '<DIR>' : formatFileSize(entry.size)}
      </span>
      <span className="w-32 flex-shrink-0 text-right text-muted-foreground tabular-nums">
        {formatModifiedAt(entry.modifiedAt)}
      </span>
    </div>
  )
}
