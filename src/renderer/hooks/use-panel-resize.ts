import { useCallback, useEffect, useRef, useState } from 'react'

export interface PanelResizeOptions {
  /** Which side of the main content the panel sits on — controls drag direction */
  side: 'left' | 'right'
  /** localStorage key that persists the width across sessions */
  storageKey: string
  minWidth: number
  maxWidth: number
  defaultWidth: number
}

export interface PanelResize {
  width: number
  /** Raw setter for programmatic adjustments (e.g. widen-on-layout-change) */
  setWidth: React.Dispatch<React.SetStateAction<number>>
  handleResizeMouseDown: (event: React.MouseEvent<HTMLButtonElement>) => void
  handleResizeKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => void
}

const KEYBOARD_RESIZE_STEP = 16

/**
 * Shared width-resize behavior for floating side panels (file explorer, filer).
 *
 * Provides a persisted, clamped width plus mouse-drag and keyboard handlers
 * for a `role="separator"` resize handle on the panel's inner edge.
 */
function readStoredWidth(
  storageKey: string,
  minWidth: number,
  maxWidth: number,
  defaultWidth: number
): number {
  try {
    const savedWidth = window.localStorage?.getItem(storageKey)
    if (!savedWidth) return defaultWidth
    const parsed = Number.parseInt(savedWidth, 10)
    if (Number.isNaN(parsed)) return defaultWidth
    return Math.max(minWidth, Math.min(maxWidth, parsed))
  } catch {
    return defaultWidth
  }
}

export function usePanelResize({
  side,
  storageKey,
  minWidth,
  maxWidth,
  defaultWidth
}: PanelResizeOptions): PanelResize {
  const [width, setWidth] = useState(() =>
    readStoredWidth(storageKey, minWidth, maxWidth, defaultWidth)
  )
  // Re-read when the panel switches to a different stored width. Doing it here
  // rather than remounting the caller keeps whatever else the panel is hosting
  // (the projects list, its scroll position) alive across the switch.
  const appliedKeyRef = useRef(storageKey)
  if (appliedKeyRef.current !== storageKey) {
    appliedKeyRef.current = storageKey
    setWidth(readStoredWidth(storageKey, minWidth, maxWidth, defaultWidth))
  }
  const resizeStateRef = useRef<{ startX: number; startWidth: number } | null>(null)
  const resizeCleanupRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    try {
      window.localStorage?.setItem(storageKey, String(width))
    } catch {
      // Ignore localStorage access failures in restricted environments.
    }
  }, [storageKey, width])

  const finalizeResizeDrag = useCallback(() => {
    resizeStateRef.current = null
    document.body.style.userSelect = ''
    if (resizeCleanupRef.current) {
      resizeCleanupRef.current()
      resizeCleanupRef.current = null
    }
  }, [])

  // Release listeners if the panel unmounts mid-drag
  useEffect(() => finalizeResizeDrag, [finalizeResizeDrag])

  const applyResizedWidth = useCallback(
    (rawWidth: number) => {
      setWidth(Math.max(minWidth, Math.min(maxWidth, rawWidth)))
    },
    [minWidth, maxWidth]
  )

  const handleResizeMouseDown = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.preventDefault()
      document.body.style.userSelect = 'none'
      resizeStateRef.current = { startX: event.clientX, startWidth: width }

      const onMouseMove = (moveEvent: MouseEvent): void => {
        const state = resizeStateRef.current
        if (!state) return
        // On the right side dragging left grows the panel, on the left side dragging right does
        const delta = moveEvent.clientX - state.startX
        applyResizedWidth(side === 'right' ? state.startWidth - delta : state.startWidth + delta)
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
    [applyResizedWidth, finalizeResizeDrag, side, width]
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
      if (event.key === 'Home') {
        applyResizedWidth(minWidth)
        return
      }
      if (event.key === 'End') {
        applyResizedWidth(maxWidth)
        return
      }
      // On the right side ArrowLeft grows the panel; on the left side ArrowRight does
      const directionalDelta = event.key === 'ArrowLeft' ? -KEYBOARD_RESIZE_STEP : KEYBOARD_RESIZE_STEP
      const signedDelta = side === 'right' ? -directionalDelta : directionalDelta
      applyResizedWidth(width + signedDelta)
    },
    [applyResizedWidth, minWidth, maxWidth, side, width]
  )

  return { width, setWidth, handleResizeMouseDown, handleResizeKeyDown }
}
