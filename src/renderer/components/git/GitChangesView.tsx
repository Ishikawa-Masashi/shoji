import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronDown, ChevronRight, Loader2, Minus, Plus } from 'lucide-react'
import { GitFileRow } from './GitFileRow'
import { useGitActions, useGitStaged, useGitStore, useGitUnstaged } from '@/stores/git-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import type { GitFileStatus } from '@shared/types/git.types'

interface GitChangesViewProps {
  /** Any path inside the working tree — the backend discovers the repo from it */
  folderPath: string
}

interface SectionProps {
  title: string
  files: GitFileStatus[]
  collapsed: boolean
  onToggleCollapsed: () => void
  actionLabel: string
  actionIcon: React.ReactNode
  onAction: () => void
  children: React.ReactNode
}

function Section({
  title,
  files,
  collapsed,
  onToggleCollapsed,
  actionLabel,
  actionIcon,
  onAction,
  children
}: SectionProps): React.JSX.Element {
  return (
    <div className="shrink-0">
      <div className="group flex items-center gap-1 h-6 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        <button
          type="button"
          onClick={onToggleCollapsed}
          className="flex items-center gap-1 min-w-0 hover:text-foreground transition-colors"
        >
          {collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
          <span className="truncate">{title}</span>
          <span className="tabular-nums">{files.length}</span>
        </button>
        {files.length > 0 && (
          <button
            type="button"
            onClick={onAction}
            className="ml-auto h-4 w-4 hidden group-hover:flex items-center justify-center rounded hover:bg-secondary hover:text-foreground"
            title={actionLabel}
            aria-label={actionLabel}
          >
            {actionIcon}
          </button>
        )}
      </div>
      {!collapsed && children}
    </div>
  )
}

export function GitChangesView({ folderPath }: GitChangesViewProps): React.JSX.Element {
  const { t } = useTranslation('git')
  const staged = useGitStaged()
  const unstaged = useGitUnstaged()
  const selection = useGitStore((state) => state.selection)
  const pendingPaths = useGitStore((state) => state.pendingPaths)
  const committing = useGitStore((state) => state.committing)
  const { select, stage, unstage, discard, stageAll, unstageAll, commit } = useGitActions()

  const [message, setMessage] = useState('')
  const [amend, setAmend] = useState(false)
  const [stagedCollapsed, setStagedCollapsed] = useState(false)
  const [unstagedCollapsed, setUnstagedCollapsed] = useState(false)

  const handleCommit = useCallback(async (): Promise<void> => {
    const didCommit = await commit(folderPath, message, amend)
    if (didCommit) {
      setMessage('')
      setAmend(false)
    }
  }, [amend, commit, message, folderPath])

  // The order the two sections render in, but only counting a section while it
  // is expanded — a collapsed section hides its rows from the DOM, so arrowing
  // must not step into files the user cannot see. If the selection pointed into
  // a section that just got collapsed, it is left alone: the next arrow key
  // simply won't find it in orderedFiles (findIndex returns -1 below) and falls
  // back to the first visible file, same as starting with nothing selected.
  const orderedFiles = useMemo(
    () => [...(stagedCollapsed ? [] : staged), ...(unstagedCollapsed ? [] : unstaged)],
    [staged, unstaged, stagedCollapsed, unstagedCollapsed]
  )

  const handleListKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>): void => {
      if (orderedFiles.length === 0) return

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const delta = e.key === 'ArrowDown' ? 1 : -1
        const currentIndex = orderedFiles.findIndex(
          (file) => selection?.path === file.path && selection.staged === file.staged
        )
        const nextIndex =
          currentIndex === -1
            ? 0
            : (currentIndex + delta + orderedFiles.length) % orderedFiles.length
        const next = orderedFiles[nextIndex]

        select({ path: next.path, staged: next.staged })
        // Same as a single click: preview, so arrowing through the list does not
        // leave a trail of pinned tabs.
        useWorkspaceStore
          .getState()
          .addDiffTab(folderPath, next.path, next.staged, { preview: true })
        return
      }

      if (e.key === 'Enter' && selection) {
        e.preventDefault()
        useWorkspaceStore.getState().addDiffTab(folderPath, selection.path, selection.staged)
      }
    },
    [orderedFiles, selection, select, folderPath]
  )

  const renderRow = (file: GitFileStatus): React.JSX.Element => (
    <GitFileRow
      key={`${file.staged ? 'staged' : 'unstaged'}:${file.path}`}
      file={file}
      isSelected={selection?.path === file.path && selection.staged === file.staged}
      isPending={pendingPaths.includes(file.path)}
      onSelect={() => {
        select({ path: file.path, staged: file.staged })
        // Single click previews in the editor area; the next one replaces it
        useWorkspaceStore
          .getState()
          .addDiffTab(folderPath, file.path, file.staged, { preview: true })
      }}
      onOpenDiff={() =>
        useWorkspaceStore.getState().addDiffTab(folderPath, file.path, file.staged)
      }
      onToggleStage={() =>
        void (file.staged ? unstage(folderPath, file.path) : stage(folderPath, file.path))
      }
      onDiscard={file.staged ? undefined : () => void discard(folderPath, file.path)}
    />
  )

  const canCommit = message.trim().length > 0 && !committing && (staged.length > 0 || amend)

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Commit box */}
      <div className="shrink-0 p-1.5 border-b border-border space-y-1.5">
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            // Ctrl/Cmd+Enter commits, matching the editors this sits next to
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canCommit) {
              e.preventDefault()
              void handleCommit()
            }
          }}
          placeholder={t('commit.placeholder')}
          rows={2}
          className="w-full resize-none rounded-sm bg-background border border-border px-1.5 py-1 text-xs outline-none focus:border-primary/60 placeholder:text-muted-foreground"
        />
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1 text-[10px] text-muted-foreground select-none">
            <input
              type="checkbox"
              checked={amend}
              onChange={(e) => setAmend(e.target.checked)}
              className="rounded border-border bg-background"
            />
            {t('commit.amend')}
          </label>
          <button
            type="button"
            onClick={() => void handleCommit()}
            disabled={!canCommit}
            className="ml-auto h-6 px-2 flex items-center gap-1 rounded-sm bg-primary text-primary-foreground text-[11px] font-medium disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary/90 transition-colors"
          >
            {committing ? <Loader2 size={11} className="animate-spin" /> : <Check size={11} />}
            {t('commit.action')}
          </button>
        </div>
      </div>

      {/* File lists */}
      <div
        className="flex-1 min-h-0 overflow-y-auto focus:outline-none"
        tabIndex={0}
        data-focus-target
        onKeyDown={handleListKeyDown}
        data-testid="git-changes-list"
      >
        {staged.length === 0 && unstaged.length === 0 ? (
          <div className="p-3 text-[11px] text-muted-foreground">{t('changes.clean')}</div>
        ) : (
          <>
            {staged.length > 0 && (
              <Section
                title={t('changes.staged')}
                files={staged}
                collapsed={stagedCollapsed}
                onToggleCollapsed={() => setStagedCollapsed((value) => !value)}
                actionLabel={t('actions.unstageAll')}
                actionIcon={<Minus size={11} />}
                onAction={() => void unstageAll(folderPath)}
              >
                {staged.map(renderRow)}
              </Section>
            )}
            {unstaged.length > 0 && (
              <Section
                title={t('changes.unstaged')}
                files={unstaged}
                collapsed={unstagedCollapsed}
                onToggleCollapsed={() => setUnstagedCollapsed((value) => !value)}
                actionLabel={t('actions.stageAll')}
                actionIcon={<Plus size={11} />}
                onAction={() => void stageAll(folderPath)}
              >
                {unstaged.map(renderRow)}
              </Section>
            )}
          </>
        )}
      </div>

    </div>
  )
}
