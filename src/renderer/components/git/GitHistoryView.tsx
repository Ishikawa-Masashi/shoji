import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { GitCommitGraph, ROW_HEIGHT } from './GitCommitGraph'
import {
  commitSubject,
  formatCommitAge,
  shortId,
  statusColorClass,
  statusLetter
} from './git-format'
import { COMMIT_PAGE_SIZE, useGitActions, useGitStore } from '@/stores/git-store'

interface GitHistoryViewProps {
  projectPath: string
}

export function GitHistoryView({ projectPath }: GitHistoryViewProps): React.JSX.Element {
  const { t } = useTranslation('git')
  const commits = useGitStore((state) => state.commits)
  const hasMoreCommits = useGitStore((state) => state.hasMoreCommits)
  const loading = useGitStore((state) => state.loading)
  const selectedCommitId = useGitStore((state) => state.selectedCommitId)
  const commitFiles = useGitStore((state) => state.commitFiles)
  const { loadCommits, selectCommit } = useGitActions()

  // Load the first page when the tab is opened for a repository
  useEffect(() => {
    if (commits.length === 0) {
      void loadCommits(projectPath)
    }
  }, [projectPath, commits.length, loadCommits])

  // Every row reserves the same width so the dots line up in a column
  const laneCount = useMemo(
    () => commits.reduce((max, commit) => Math.max(max, commit.lane + 1), 1),
    [commits]
  )

  if (commits.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-[11px] text-muted-foreground">
        {loading ? <Loader2 size={13} className="animate-spin" /> : t('history.empty')}
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto">
        {commits.map((commit) => {
          const isSelected = commit.id === selectedCommitId
          return (
            <div key={commit.id}>
              <div
                className={cn(
                  'flex items-center gap-1 pr-2 text-xs cursor-pointer select-none transition-colors',
                  isSelected ? 'bg-primary/15 text-foreground' : 'hover:bg-secondary/60'
                )}
                style={{ height: ROW_HEIGHT }}
                onClick={() =>
                  void selectCommit(projectPath, isSelected ? null : commit.id)
                }
                title={commit.message}
              >
                <GitCommitGraph
                  lane={commit.lane}
                  lines={commit.lines}
                  laneCount={laneCount}
                />
                {commit.branches.map((branch) => (
                  <span
                    key={branch}
                    className="shrink-0 px-1 rounded-sm bg-primary/20 text-primary text-[9px] leading-4 max-w-20 truncate"
                  >
                    {branch}
                  </span>
                ))}
                {commit.tags.map((tag) => (
                  <span
                    key={tag}
                    className="shrink-0 px-1 rounded-sm bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[9px] leading-4 max-w-20 truncate"
                  >
                    {tag}
                  </span>
                ))}
                <span className="truncate">{commitSubject(commit.message)}</span>
                <span className="ml-auto shrink-0 pl-1 text-[10px] text-muted-foreground tabular-nums">
                  {formatCommitAge(commit.timestamp)}
                </span>
              </div>

              {/* Files touched by the selected commit */}
              {isSelected && (
                <div className="bg-card/40 border-y border-border py-1">
                  <div className="px-2 pb-1 text-[10px] text-muted-foreground">
                    <span className="font-mono">{shortId(commit.id)}</span>
                    <span className="px-1">·</span>
                    <span className="truncate">{commit.author}</span>
                  </div>
                  {commitFiles === null ? (
                    <div className="px-2 text-[10px] text-muted-foreground">
                      {t('diff.loading')}
                    </div>
                  ) : commitFiles.length === 0 ? (
                    <div className="px-2 text-[10px] text-muted-foreground">
                      {t('history.noFiles')}
                    </div>
                  ) : (
                    commitFiles.map((file) => (
                      <div
                        key={file.path}
                        className="flex items-center gap-1 h-5 px-2 text-[11px]"
                        title={file.path}
                      >
                        <span
                          className={cn(
                            'w-3 text-center font-medium',
                            statusColorClass(file.status)
                          )}
                        >
                          {statusLetter(file.status)}
                        </span>
                        <span className="truncate" dir="rtl">
                          {file.path}
                        </span>
                        <span className="ml-auto shrink-0 tabular-nums text-[10px]">
                          <span className="text-emerald-500">+{file.additions}</span>{' '}
                          <span className="text-destructive">−{file.deletions}</span>
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {hasMoreCommits && (
        <button
          type="button"
          onClick={() => void loadCommits(projectPath, commits.length + COMMIT_PAGE_SIZE)}
          disabled={loading}
          className="shrink-0 h-6 border-t border-border text-[10px] text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors disabled:opacity-50"
        >
          {loading ? t('history.loading') : t('history.loadMore')}
        </button>
      )}
    </div>
  )
}
