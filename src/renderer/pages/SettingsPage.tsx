import { useCallback, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Settings as SettingsIcon, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import ProjectSettings from './ProjectSettings'
import AppPreferences from './AppPreferences'
import { useActiveProject } from '@/stores/project-store'
import {
  SETTINGS_CATEGORIES,
  findCategory,
  resolveCategory
} from './settings/settings-categories'
import type { SettingsCategory, SettingsCategoryId, SettingsScope } from './settings/settings-categories'

const SCOPE_ORDER: SettingsScope[] = ['project', 'app']

const GROUPS = SCOPE_ORDER.map((scope) => ({
  scope,
  labelKey: `scopes.${scope}`,
  categories: SETTINGS_CATEGORIES.filter((category) => category.scope === scope)
}))

/**
 * The single settings screen.
 *
 * Its left nav names the scope of every group, which is the thing the old
 * "Settings" / "Preferences" split could not express: both titles were
 * synonyms, so which one held a given option was unguessable.
 */
export default function SettingsPage(): React.JSX.Element {
  const { t } = useTranslation('settings')
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const activeProject = useActiveProject()
  const [isProjectDirty, setIsProjectDirty] = useState(false)
  const [isCloseConfirmOpen, setIsCloseConfirmOpen] = useState(false)

  const activeCategory: SettingsCategory = findCategory(
    resolveCategory(searchParams.get('category'))
  )

  const selectCategory = useCallback(
    (id: SettingsCategoryId) => {
      setSearchParams({ category: id }, { replace: true })
    },
    [setSearchParams]
  )

  const close = useCallback(() => {
    if (isProjectDirty) {
      setIsCloseConfirmOpen(true)
      return
    }
    navigate('/')
  }, [isProjectDirty, navigate])

  return (
    <>
      <main className="flex-1 flex flex-col min-w-0 h-full">
        <div className="h-16 flex items-center justify-between px-8 border-b border-border bg-card shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded text-primary">
              <SettingsIcon size={20} />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-foreground leading-tight">
                {t('title')}
              </h1>
              <p className="text-xs text-muted-foreground">
                {activeCategory.scope === 'project' ? (
                  <>
                    {t('subtitle.project')}{' '}
                    <span className="font-semibold text-secondary-foreground">
                      {activeProject?.name ?? '—'}
                    </span>
                  </>
                ) : (
                  t('subtitle.app')
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={close}
            className="group flex items-center justify-center h-8 w-8 rounded-md hover:bg-secondary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            title={t('close')}
            aria-label={t('close')}
          >
            <X size={18} className="text-muted-foreground group-hover:text-foreground" />
          </button>
        </div>

        <div className="flex-1 flex min-h-0">
          <nav
            className="w-56 shrink-0 border-r border-border overflow-y-auto py-3"
            aria-label={t('title')}
            data-testid="settings-nav"
          >
            {GROUPS.map((group) => (
              <div key={group.scope} className="mb-4">
                <p className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t(group.labelKey)}
                </p>
                {group.categories.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => selectCategory(category.id)}
                    className={cn(
                      'w-full text-left px-4 py-1.5 text-sm transition-colors border-l-2',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset',
                      category.id === activeCategory.id
                        ? 'border-primary bg-secondary/60 text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-secondary/30'
                    )}
                    aria-current={category.id === activeCategory.id ? 'page' : undefined}
                    data-testid={`settings-category-${category.id}`}
                  >
                    {t(category.labelKey)}
                  </button>
                ))}
              </div>
            ))}
          </nav>

          {/* Both stay mounted so switching category never discards in-progress
              edits — the project page saves explicitly. */}
          <div className="flex-1 min-w-0 flex">
            <ProjectSettings
              activeSection={activeCategory.scope === 'project' ? activeCategory.id : null}
              onDirtyChange={setIsProjectDirty}
            />
            <AppPreferences
              activeSection={activeCategory.scope === 'app' ? activeCategory.id : null}
            />
          </div>
        </div>
      </main>

      <ConfirmDialog
        isOpen={isCloseConfirmOpen}
        title="Unsaved Changes"
        message={`You have unsaved changes in ${activeProject?.name ?? 'this project'}. Leaving will discard them.`}
        confirmLabel="Leave"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={() => {
          setIsCloseConfirmOpen(false)
          navigate('/')
        }}
        onCancel={() => setIsCloseConfirmOpen(false)}
      />
    </>
  )
}
