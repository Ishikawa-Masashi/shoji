import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Minus, Plus, Undo2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { directoryName, fileName, statusColorClass, statusLetter } from './git-format'
import type { GitFileStatus } from '@shared/types/git.types'

interface GitFileRowProps {
  file: GitFileStatus
  isSelected: boolean
  /** A stage/unstage/discard for this path is in flight */
  isPending: boolean
  onSelect: () => void
  /** Open the full side-by-side diff in the editor area */
  onOpenDiff: () => void
  /** Stage when unstaged, unstage when staged */
  onToggleStage: () => void
  /** Only offered for unstaged rows — staged changes are discarded by unstaging first */
  onDiscard?: () => void
}

export const GitFileRow = memo(function GitFileRow({
  file,
  isSelected,
  isPending,
  onSelect,
  onOpenDiff,
  onToggleStage,
  onDiscard
}: GitFileRowProps): React.JSX.Element {
  const { t } = useTranslation('git')
  const directory = directoryName(file.path)

  return (
    <div
      className={cn(
        'group flex items-center gap-1 h-6 pl-2 pr-1 text-xs cursor-pointer select-none transition-colors',
        isSelected ? 'bg-primary/15 text-foreground' : 'hover:bg-secondary/60',
        isPending && 'opacity-50 pointer-events-none'
      )}
      onClick={onSelect}
      onDoubleClick={onOpenDiff}
      title={t('actions.openDiffHint', { path: file.path })}
    >
      <span className="truncate">{fileName(file.path)}</span>
      {directory && (
        <span className="truncate text-[10px] text-muted-foreground" dir="rtl">
          {directory}
        </span>
      )}

      <span className="ml-auto flex items-center gap-0.5 shrink-0">
        {onDiscard && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onDiscard()
            }}
            className="h-4 w-4 hidden group-hover:flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-destructive"
            title={t('actions.discard')}
            aria-label={t('actions.discard')}
          >
            <Undo2 size={11} />
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onToggleStage()
          }}
          className="h-4 w-4 hidden group-hover:flex items-center justify-center rounded hover:bg-secondary text-muted-foreground hover:text-foreground"
          title={file.staged ? t('actions.unstage') : t('actions.stage')}
          aria-label={file.staged ? t('actions.unstage') : t('actions.stage')}
        >
          {file.staged ? <Minus size={11} /> : <Plus size={11} />}
        </button>
        <span
          className={cn(
            'w-3 text-center font-medium tabular-nums',
            statusColorClass(file.status)
          )}
          title={file.status}
        >
          {statusLetter(file.status)}
        </span>
      </span>
    </div>
  )
})
