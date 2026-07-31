import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Columns2, FileWarning, Loader2, Rows2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useMonacoDiff, type DiffLayout } from '@/hooks/use-monaco-diff'
import { usePersistedChoice } from '@/hooks/use-persisted-choice'
import { detectLanguage } from '@/stores/editor-store'
import { gitApi } from '@/lib/api'
import { fileName } from './git-format'
import type { GitFileVersions } from '@shared/types/git.types'

const LAYOUT_STORAGE_KEY = 'termul:git-diff-layout'
const LAYOUTS: readonly DiffLayout[] = ['split', 'unified']

interface GitDiffPanelProps {
  /** Any path inside the working tree */
  repoPath: string
  /** Repository-relative path being compared */
  filePath: string
  /** HEAD→index when true, index→working tree otherwise */
  staged: boolean
  isVisible: boolean
}

/**
 * Full-width diff for one file, rendered in a workspace pane. The sidebar keeps
 * its narrow unified preview; this is the side-by-side view for actually
 * reading a change.
 */
export function GitDiffPanel({
  repoPath,
  filePath,
  staged,
  isVisible
}: GitDiffPanelProps): React.JSX.Element {
  const { t } = useTranslation('git')
  const containerRef = useRef<HTMLDivElement>(null)
  const [versions, setVersions] = useState<GitFileVersions | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [layout, setLayout] = usePersistedChoice<DiffLayout>(LAYOUT_STORAGE_KEY, LAYOUTS, 'split')

  useEffect(() => {
    let cancelled = false

    void (async () => {
      const result = await gitApi.getFileVersions(repoPath, filePath, staged)
      if (cancelled) return
      if (result.success) {
        setVersions(result.data)
        setError(null)
      } else {
        setVersions(null)
        setError(result.error)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [repoPath, filePath, staged])

  useMonacoDiff(containerRef, {
    original: versions?.original ?? '',
    modified: versions?.modified ?? '',
    language: detectLanguage(filePath),
    layout,
    // The container is always mounted so the ref is stable; gate on the load
    // instead, so the view is built exactly once the documents are known.
    enabled: versions !== null && !versions.binary
  })

  const layouts: { id: DiffLayout; label: string; icon: typeof Columns2 }[] = [
    { id: 'split', label: t('diff.sideBySide'), icon: Columns2 },
    { id: 'unified', label: t('diff.unified'), icon: Rows2 }
  ]

  return (
    <div className={cn('w-full h-full flex flex-col bg-background', !isVisible && 'hidden')}>
      {/* Toolbar */}
      <div className="shrink-0 h-8 flex items-center gap-2 px-2 border-b border-border">
        <span className="text-xs font-medium truncate" title={filePath}>
          {fileName(filePath)}
        </span>
        <span className="text-[10px] text-muted-foreground truncate" dir="rtl">
          {filePath}
        </span>
        <span className="ml-auto shrink-0 flex items-center gap-1">
          <span className="text-[10px] text-muted-foreground pr-1">
            {staged ? t('diff.headToIndex') : t('diff.indexToWorkingTree')}
          </span>
          {layouts.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setLayout(option.id)}
              className={cn(
                'h-5 w-5 flex items-center justify-center rounded transition-colors',
                layout === option.id
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
              )}
              title={option.label}
              aria-label={option.label}
              aria-pressed={layout === option.id}
            >
              <option.icon size={12} />
            </button>
          ))}
        </span>
      </div>

      {/* Diff — the container stays mounted so the diff editor always has a
          parent to attach to; the states below overlay it. */}
      <div className="flex-1 min-h-0 relative">
        <div ref={containerRef} className="absolute inset-0 overflow-auto text-xs" />

        {error ? (
          <div className="absolute inset-0 flex items-center justify-center gap-1 bg-background text-xs text-destructive">
            <FileWarning size={13} />
            {error}
          </div>
        ) : versions === null ? (
          <div className="absolute inset-0 flex items-center justify-center bg-background text-muted-foreground">
            <Loader2 size={14} className="animate-spin" />
          </div>
        ) : versions.binary ? (
          <div className="absolute inset-0 flex items-center justify-center bg-background text-xs text-muted-foreground">
            {t('diff.binary')}
          </div>
        ) : null}
      </div>
    </div>
  )
}
