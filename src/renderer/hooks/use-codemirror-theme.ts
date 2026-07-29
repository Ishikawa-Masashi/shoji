import { useEffect, useRef } from 'react'
import { Compartment } from '@codemirror/state'
import { createTermulTheme } from '@/components/editor/codemirror-theme'
import type { StateEffect } from '@codemirror/state'

/** True when the app is currently in dark mode. */
export function isDarkMode(): boolean {
  return document.documentElement.classList.contains('dark')
}

/**
 * A theme Compartment that follows the app's light/dark switch.
 *
 * The theme is toggled by a `dark` class on `<html>`, so every CodeMirror
 * surface has to watch that attribute and reconfigure itself. Callers put
 * `compartment.of(createTermulTheme(isDarkMode()))` in their extensions and
 * hand back an `apply` that dispatches the effect to whichever views they own —
 * a plain editor has one, a merge view has two.
 */
export function useCodeMirrorTheme(
  apply: (effect: StateEffect<unknown>) => void
): React.RefObject<Compartment> {
  const compartment = useRef(new Compartment())
  const applyRef = useRef(apply)
  applyRef.current = apply

  useEffect(() => {
    const observer = new MutationObserver(() => {
      applyRef.current(compartment.current.reconfigure(createTermulTheme(isDarkMode())))
    })

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class']
    })

    return () => observer.disconnect()
  }, [])

  return compartment
}
