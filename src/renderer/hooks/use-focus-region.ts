import { useCallback, useRef } from 'react'
import { registerFocusRegion } from '@/lib/focus-regions'

/**
 * Register the element the returned ref is attached to as a navigable region.
 *
 * Registration follows the element, not a mount effect, so a region that
 * unmounts — a collapsed sidebar, a hidden dock — drops out of the candidate
 * list by itself. That is what makes "skip hidden regions" fall out for free
 * instead of needing a visibility snapshot.
 */
export function useFocusRegion(
  id: string,
  focus: () => boolean
): (element: HTMLElement | null) => void {
  // The callback changes identity on every render of most callers. Holding it
  // in a ref keeps the ref callback stable, so the region is not torn down and
  // re-registered on each render.
  const focusRef = useRef(focus)
  focusRef.current = focus

  const unregisterRef = useRef<(() => void) | null>(null)

  return useCallback(
    (element: HTMLElement | null) => {
      unregisterRef.current?.()
      unregisterRef.current = null
      if (!element) return

      // Marks the element for the "region holds the keyboard" outline in
      // index.css. Set here rather than at the five call sites so every region
      // is indicated the same way, and none can be added without it.
      element.dataset.focusRegion = id

      const unregister = registerFocusRegion({
        id,
        element,
        focus: () => focusRef.current()
      })
      unregisterRef.current = () => {
        delete element.dataset.focusRegion
        unregister()
      }
    },
    [id]
  )
}
