import { useCallback, useEffect, useRef, useState } from 'react'
import { Columns2, Rows2, Square, SquareSplitHorizontal, X } from 'lucide-react'
import { toast } from 'sonner'
import { FilerPanel } from './FilerPanel'
import { useFilerVisible } from '@/stores/filer-store'
import { useUpdatePanelVisibility } from '@/hooks/use-app-settings'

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

function loadStoredOrientation(): FilerOrientation {
  try {
    const saved = window.localStorage?.getItem(FILER_ORIENTATION_STORAGE_KEY)
    return saved === 'horizontal' ? 'horizontal' : 'vertical'
  } catch {
    return 'vertical'
  }
}

function loadStoredPaneMode(): FilerPaneMode {
  try {
    const saved = window.localStorage?.getItem(FILER_PANE_MODE_STORAGE_KEY)
    return saved === 'single' ? 'single' : 'dual'
  } catch {
    return 'dual'
  }
}

interface FilerSidebarProps {
  /** One filer instance per project — the project id doubles as the filer id */
  filerId: string
}

export function FilerSidebar({ filerId }: FilerSidebarProps): React.JSX.Element {
  const isVisible = useFilerVisible()
  const updatePanelVisibility = useUpdatePanelVisibility()

  const [filerWidth, setFilerWidth] = useState(() => {
    try {
      const savedWidth = window.localStorage?.getItem(FILER_WIDTH_STORAGE_KEY)
      if (!savedWidth) return FILER_DEFAULT_WIDTH
      const parsed = Number.parseInt(savedWidth, 10)
      if (Number.isNaN(parsed)) return FILER_DEFAULT_WIDTH
      return Math.max(FILER_MIN_WIDTH, Math.min(FILER_MAX_WIDTH, parsed))
    } catch {
      return FILER_DEFAULT_WIDTH
    }
  })
  const [orientation, setOrientation] = useState<FilerOrientation>(loadStoredOrientation)
  const [paneMode, setPaneMode] = useState<FilerPaneMode>(loadStoredPaneMode)
  const resizeStateRef = useRef<{ startX: number; startWidth: number } | null>(null)
  const resizeCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    try {
      window.localStorage?.setItem(FILER_WIDTH_STORAGE_KEY, String(filerWidth))
    } catch {
      // Ignore localStorage access failures in restricted environments.
    }
  }, [filerWidth])

  useEffect(() => {
    try {
      window.localStorage?.setItem(FILER_ORIENTATION_STORAGE_KEY, orientation)
    } catch {
      // Ignore localStorage access failures in restricted environments.
    }
  }, [orientation])

  useEffect(() => {
    try {
      window.localStorage?.setItem(FILER_PANE_MODE_STORAGE_KEY, paneMode)
    } catch {
      // Ignore localStorage access failures in restricted environments.
    }
  }, [paneMode])

  const toggleOrientation = useCallback(() => {
    setOrientation((current) => {
      const next = current === 'vertical' ? 'horizontal' : 'vertical'
      if (next === 'horizontal') {
        // Side-by-side panes need room to breathe — widen the panel if cramped
        setFilerWidth((width) => Math.max(width, HORIZONTAL_COMFORT_WIDTH))
      }
      return next
    })
  }, [])

  const togglePaneMode = useCallback(() => {
    setPaneMode((current) => {
      const next: FilerPaneMode = current === 'dual' ? 'single' : 'dual'
      if (next === 'dual' && orientation === 'horizontal') {
        // Returning to side-by-side panes — widen the panel if cramped
        setFilerWidth((width) => Math.max(width, HORIZONTAL_COMFORT_WIDTH))
      }
      return next
    })
  }, [orientation])

  const finalizeResizeDrag = useCallback(() => {
    resizeStateRef.current = null
    document.body.style.userSelect = ''
    if (resizeCleanupRef.current) {
      resizeCleanupRef.current()
      resizeCleanupRef.current = null
    }
  }, [])

  useEffect(() => finalizeResizeDrag, [finalizeResizeDrag])

  const applyResizedWidth = useCallback((rawWidth: number) => {
    const nextWidth = Math.max(FILER_MIN_WIDTH, Math.min(FILER_MAX_WIDTH, rawWidth))
    setFilerWidth(nextWidth)
  }, [])

  const handleResizeMouseDown = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault()
      document.body.style.userSelect = 'none'
      resizeStateRef.current = { startX: event.clientX, startWidth: filerWidth }

      const onMouseMove = (moveEvent: MouseEvent): void => {
        const state = resizeStateRef.current
        if (!state) return
        // Panel sits on the right edge, so dragging left grows the panel
        const delta = moveEvent.clientX - state.startX
        applyResizedWidth(state.startWidth - delta)
      }

      const onMouseUp = (): void => {
        finalizeResizeDrag()
      }

      const onWindowBlur = (): void => {
        finalizeResizeDrag()
      }

      document.addEventListener('mousemove', onMouseMove)
      document.addEventListener('mouseup', onMouseUp)
      window.addEventListener('blur', onWindowBlur)
      resizeCleanupRef.current = () => {
        document.removeEventListener('mousemove', onMouseMove)
        document.removeEventListener('mouseup', onMouseUp)
        window.removeEventListener('blur', onWindowBlur)
      }
    },
    [applyResizedWidth, filerWidth, finalizeResizeDrag]
  )

  const handleResizeKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (
        event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight' &&
        event.key !== 'Home' &&
        event.key !== 'End'
      ) {
        return
      }
      event.preventDefault()
      const step = 16
      if (event.key === 'Home') {
        applyResizedWidth(FILER_MIN_WIDTH)
        return
      }
      if (event.key === 'End') {
        applyResizedWidth(FILER_MAX_WIDTH)
        return
      }
      // Panel is on the right edge: ArrowLeft grows it, ArrowRight shrinks it
      const delta = event.key === 'ArrowLeft' ? step : -step
      applyResizedWidth(filerWidth + delta)
    },
    [applyResizedWidth, filerWidth]
  )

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
          Filer
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={togglePaneMode}
            className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
            title={paneMode === 'dual' ? 'Switch to single pane' : 'Switch to dual pane'}
            aria-label={
              paneMode === 'dual' ? 'Switch to single pane' : 'Switch to dual pane'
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
                  ? 'Switch to side-by-side panes'
                  : 'Switch to stacked panes'
              }
              aria-label={
                orientation === 'vertical'
                  ? 'Switch to side-by-side panes'
                  : 'Switch to stacked panes'
              }
            >
              {orientation === 'vertical' ? <Columns2 size={14} /> : <Rows2 size={14} />}
            </button>
          )}
          <button
            type="button"
            onClick={handleClose}
            className="text-muted-foreground hover:text-foreground transition-colors p-0.5"
            title="Close Filer"
            aria-label="Close filer panel"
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
        className="absolute left-0 top-0 h-full w-1 cursor-col-resize bg-transparent hover:bg-primary/20"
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
