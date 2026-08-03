import { useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertCircle, GitBranch, History, Loader2, RefreshCw, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { GitChangesView } from './GitChangesView'
import { GitHistoryView } from './GitHistoryView'
import { formatHead } from './git-format'
import { useGitActions, useGitStore } from '@/stores/git-store'
import { useUpdatePanelVisibility } from '@/hooks/use-app-settings'
import type { GitTab } from '@/stores/git-store'

interface GitSidebarProps {
  /** Active project path — any directory inside the working tree */
  projectPath: string
}

export function GitSidebar({ projectPath }: GitSidebarProps): React.JSX.Element {
  const { t } = useTranslation('git')
  const updatePanelVisibility = useUpdatePanelVisibility()

  const isRepository = useGitStore((state) => state.isRepository)
  const head = useGitStore((state) => state.head)
  const loading = useGitStore((state) => state.loading)
  const error = useGitStore((state) => state.error)
  const activeTab = useGitStore((state) => state.activeTab)
  const { refresh, setActiveTab, reset } = useGitActions()

  // Load on mount and whenever the project changes; the previous project's
  // status must not linger while the new one loads.
  useEffect(() => {
    reset()
    void refresh(projectPath)
  }, [projectPath, refresh, reset])

  const handleClose = useCallback(() => {
    void updatePanelVisibility('sidebarVisible', false).catch((cause) => {
      toast.error(cause instanceof Error ? cause.message : 'Failed to hide the sidebar')
    })
  }, [updatePanelVisibility])

  const tabs: { id: GitTab; label: string; icon: typeof GitBranch }[] = [
    { id: 'changes', label: t('tabs.changes'), icon: GitBranch },
    { id: 'history', label: t('tabs.history'), icon: History }
  ]

  return (
    <div
      id="git-panel"
      className="flex flex-col bg-background text-foreground rounded-xl h-full overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center gap-1 px-3 h-10 border-b border-border flex-shrink-0">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          {t('title')}
        </span>
        {head && (
          <span
            className="ml-1 min-w-0 truncate text-[11px] text-muted-foreground"
            title={head.upstream ? `${head.branch} → ${head.upstream}` : head.branch}
          >
            {formatHead(head)}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => void refresh(projectPath)}
            disabled={loading}
            className="text-muted-foreground hover:text-foreground transition-colors p-0.5 disabled:opacity-50"
            title={t('actions.refresh')}
            aria-label={t('actions.refresh')}
          >
            {loading ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
            title={t('close')}
            aria-label={t('close')}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {!isRepository ? (
        <div className="flex-1 flex items-center justify-center px-4 text-center text-[11px] text-muted-foreground">
          {loading ? <Loader2 size={13} className="animate-spin" /> : t('notARepository')}
        </div>
      ) : (
        <>
          {/* Tabs */}
          <div className="shrink-0 flex items-center border-b border-border">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'flex-1 h-7 flex items-center justify-center gap-1 text-[11px] border-b-2 transition-colors',
                  activeTab === tab.id
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                <tab.icon size={11} />
                {tab.label}
              </button>
            ))}
          </div>

          {error && (
            <div className="shrink-0 flex items-start gap-1 px-2 py-1 bg-destructive/10 text-destructive text-[10px]">
              <AlertCircle size={11} className="mt-px shrink-0" />
              <span className="min-w-0 break-words">{error}</span>
            </div>
          )}

          {activeTab === 'changes' ? (
            <GitChangesView projectPath={projectPath} />
          ) : (
            <GitHistoryView projectPath={projectPath} />
          )}
        </>
      )}

    </div>
  )
}
