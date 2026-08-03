import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Columns2, Rows2, Square, SquareSplitHorizontal } from 'lucide-react'
import { FilerPanel } from './FilerPanel'
import { usePersistedChoice } from '@/hooks/use-persisted-choice'

const FILER_ORIENTATION_STORAGE_KEY = 'termul:filer-orientation'
const FILER_PANE_MODE_STORAGE_KEY = 'termul:filer-pane-mode'

type FilerOrientation = 'horizontal' | 'vertical'
type FilerPaneMode = 'single' | 'dual'

interface FilerWorkspacePanelProps {
  /** One filer instance per project — the project id doubles as the filer id */
  filerId: string
  isVisible: boolean
}

/**
 * The filer as a workspace surface.
 *
 * It used to be a sidebar view, where two side-by-side panes took roughly half
 * the window and left the editor and terminal squeezed. As a pane tab it gets
 * the room it was always asking for, can sit beside an editor in a split, and
 * closes like any other tab.
 */
export function FilerWorkspacePanel({
  filerId,
  isVisible
}: FilerWorkspacePanelProps): React.JSX.Element {
  const { t } = useTranslation('filer')

  const [orientation, setOrientation] = usePersistedChoice<FilerOrientation>(
    FILER_ORIENTATION_STORAGE_KEY,
    ['horizontal', 'vertical'],
    // A main surface is wide enough for side-by-side panes, which is the layout
    // the filer is built around; the sidebar had to default to stacked.
    'horizontal'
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

  return (
    <div
      id="filer-panel"
      className="flex flex-col bg-background text-foreground h-full w-full"
    >
      {/* Layout controls. The title and close button live in the tab itself. */}
      <div className="flex items-center justify-end gap-1 px-3 h-8 border-b border-border shrink-0">
        <button
          type="button"
          onClick={togglePaneMode}
          className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
          title={paneMode === 'dual' ? t('paneMode.toSingle') : t('paneMode.toDual')}
          aria-label={paneMode === 'dual' ? t('paneMode.toSingle') : t('paneMode.toDual')}
        >
          {paneMode === 'dual' ? <Square size={14} /> : <SquareSplitHorizontal size={14} />}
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
      </div>

      <div className="flex-1 min-h-0">
        <FilerPanel
          filerId={filerId}
          isVisible={isVisible}
          orientation={orientation}
          paneMode={paneMode}
        />
      </div>
    </div>
  )
}
