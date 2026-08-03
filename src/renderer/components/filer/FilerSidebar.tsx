import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Columns2, Rows2, Square, SquareSplitHorizontal, X } from 'lucide-react'
import { toast } from 'sonner'
import { FilerPanel } from './FilerPanel'
import { useFilerVisible } from '@/stores/filer-store'
import { useUpdatePanelVisibility } from '@/hooks/use-app-settings'
import { usePersistedChoice } from '@/hooks/use-persisted-choice'

const FILER_ORIENTATION_STORAGE_KEY = 'termul:filer-orientation'
const FILER_PANE_MODE_STORAGE_KEY = 'termul:filer-pane-mode'

type FilerOrientation = 'horizontal' | 'vertical'
type FilerPaneMode = 'single' | 'dual'

interface FilerSidebarProps {
  /** One filer instance per project — the project id doubles as the filer id */
  filerId: string
}

export function FilerSidebar({ filerId }: FilerSidebarProps): React.JSX.Element {
  const { t } = useTranslation('filer')
  const isVisible = useFilerVisible()
  const updatePanelVisibility = useUpdatePanelVisibility()

  const [orientation, setOrientation] = usePersistedChoice<FilerOrientation>(
    FILER_ORIENTATION_STORAGE_KEY,
    ['horizontal', 'vertical'],
    'vertical'
  )
  const [paneMode, setPaneMode] = usePersistedChoice<FilerPaneMode>(
    FILER_PANE_MODE_STORAGE_KEY,
    ['single', 'dual'],
    'dual'
  )

  const toggleOrientation = useCallback(() => {
    setOrientation((current) => (current === 'vertical' ? 'horizontal' : 'vertical'))
  }, [setOrientation])

  const togglePaneMode = useCallback(() => {
    setPaneMode((current) => (current === 'dual' ? 'single' : 'dual'))
  }, [setPaneMode])

  const handleClose = useCallback(() => {
    void updatePanelVisibility('sidebarVisible', false).catch((error) => {
      toast.error(
        error instanceof Error ? error.message : 'Failed to hide the sidebar'
      )
    })
  }, [updatePanelVisibility])

  if (!isVisible) return <></>

  return (
    <div
      id="filer-panel"
      className="flex flex-col bg-background text-foreground rounded-xl h-full"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 h-10 border-b border-border flex-shrink-0 rounded-t-xl">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          {t('title')}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={togglePaneMode}
            className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
            title={paneMode === 'dual' ? t('paneMode.toSingle') : t('paneMode.toDual')}
            aria-label={
              paneMode === 'dual' ? t('paneMode.toSingle') : t('paneMode.toDual')
            }
          >
            {paneMode === 'dual' ? (
              <Square size={14} />
            ) : (
              <SquareSplitHorizontal size={14} />
            )}
          </button>
          {paneMode === 'dual' && (
            <button
              type="button"
              onClick={toggleOrientation}
              className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
              title={
                orientation === 'vertical'
                  ? t('orientation.toSideBySide')
                  : t('orientation.toStacked')
              }
              aria-label={
                orientation === 'vertical'
                  ? t('orientation.toSideBySide')
                  : t('orientation.toStacked')
              }
            >
              {orientation === 'vertical' ? <Columns2 size={14} /> : <Rows2 size={14} />}
            </button>
          )}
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

      {/* Filer panes — single or dual, stacked or side-by-side per user preference */}
      <div className="flex-1 min-h-0">
        <FilerPanel
          filerId={filerId}
          isVisible
          orientation={orientation}
          paneMode={paneMode}
        />
      </div>

    </div>
  )
}
