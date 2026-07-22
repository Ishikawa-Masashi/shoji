import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Columns2, Rows2, Square, SquareSplitHorizontal, X } from 'lucide-react'
import { toast } from 'sonner'
import { FilerPanel } from './FilerPanel'
import { useFilerVisible } from '@/stores/filer-store'
import { useUpdatePanelVisibility } from '@/hooks/use-app-settings'
import { usePanelResize } from '@/hooks/use-panel-resize'

const FILER_MIN_WIDTH = 280
const FILER_MAX_WIDTH = 960
const FILER_DEFAULT_WIDTH = 320
// Minimum comfortable width when panes sit side by side
const HORIZONTAL_COMFORT_WIDTH = 560
const FILER_WIDTH_STORAGE_KEY = 'termul:filer-width'
const FILER_ORIENTATION_STORAGE_KEY = 'termul:filer-orientation'
const FILER_PANE_MODE_STORAGE_KEY = 'termul:filer-pane-mode'

type FilerOrientation = 'horizontal' | 'vertical'
type FilerPaneMode = 'single' | 'dual'

/** useState persisted to localStorage, constrained to a known set of choices */
function usePersistedChoice<T extends string>(
  storageKey: string,
  choices: readonly T[],
  fallback: T
): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = window.localStorage?.getItem(storageKey)
      return choices.includes(saved as T) ? (saved as T) : fallback
    } catch {
      return fallback
    }
  })

  useEffect(() => {
    try {
      window.localStorage?.setItem(storageKey, value)
    } catch {
      // Ignore localStorage access failures in restricted environments.
    }
  }, [storageKey, value])

  return [value, setValue]
}

interface FilerSidebarProps {
  /** One filer instance per project — the project id doubles as the filer id */
  filerId: string
  /** Which side of the main content the panel sits on — controls the resize handle */
  side?: 'left' | 'right'
}

export function FilerSidebar({ filerId, side = 'right' }: FilerSidebarProps): React.JSX.Element {
  const { t } = useTranslation('filer')
  const isVisible = useFilerVisible()
  const updatePanelVisibility = useUpdatePanelVisibility()

  const {
    width: filerWidth,
    setWidth: setFilerWidth,
    handleResizeMouseDown,
    handleResizeKeyDown
  } = usePanelResize({
    side,
    storageKey: FILER_WIDTH_STORAGE_KEY,
    minWidth: FILER_MIN_WIDTH,
    maxWidth: FILER_MAX_WIDTH,
    defaultWidth: FILER_DEFAULT_WIDTH
  })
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
    setOrientation((current) => {
      const next = current === 'vertical' ? 'horizontal' : 'vertical'
      if (next === 'horizontal') {
        // Side-by-side panes need room to breathe — widen the panel if cramped
        setFilerWidth((width) => Math.max(width, HORIZONTAL_COMFORT_WIDTH))
      }
      return next
    })
  }, [setOrientation, setFilerWidth])

  const togglePaneMode = useCallback(() => {
    setPaneMode((current) => {
      const next: FilerPaneMode = current === 'dual' ? 'single' : 'dual'
      if (next === 'dual' && orientation === 'horizontal') {
        // Returning to side-by-side panes — widen the panel if cramped
        setFilerWidth((width) => Math.max(width, HORIZONTAL_COMFORT_WIDTH))
      }
      return next
    })
  }, [orientation, setPaneMode, setFilerWidth])

  const handleClose = useCallback(() => {
    void updatePanelVisibility('filerVisible', false).catch((error) => {
      toast.error(
        error instanceof Error ? error.message : 'Failed to update filer visibility'
      )
    })
  }, [updatePanelVisibility])

  if (!isVisible) return <></>

  return (
    <div
      id="filer-panel"
      className="relative flex flex-col bg-background text-foreground rounded-xl flex-shrink-0 h-full"
      style={{ width: filerWidth }}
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

      <button
        type="button"
        onMouseDown={handleResizeMouseDown}
        onKeyDown={handleResizeKeyDown}
        className={`absolute ${side === 'right' ? 'left-0' : 'right-0'} top-0 h-full w-1 cursor-col-resize bg-transparent hover:bg-primary/20`}
        title="Drag to resize filer"
        aria-label="Resize filer panel"
        role="separator"
        aria-controls="filer-panel"
        aria-valuenow={filerWidth}
        aria-valuemin={FILER_MIN_WIDTH}
        aria-valuemax={FILER_MAX_WIDTH}
      />
    </div>
  )
}
