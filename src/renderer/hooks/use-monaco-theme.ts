import { monaco } from '@/lib/monaco-setup'

/** Monaco's built-in themes, picked to match the app's light/dark switch. */
const DARK_THEME = 'vs-dark'
const LIGHT_THEME = 'vs'

/** True when the app is currently in dark mode. */
export function isDarkMode(): boolean {
  return document.documentElement.classList.contains('dark')
}

export function currentMonacoTheme(): string {
  return isDarkMode() ? DARK_THEME : LIGHT_THEME
}

let observer: MutationObserver | null = null

/**
 * Keep Monaco on the theme matching the app's light/dark switch.
 *
 * `setTheme` is global to Monaco rather than per editor, so one observer covers
 * every editor and diff view — installing it per hook consumer would mean N
 * observers all firing the same global call for one toggle. Called from
 * `setupMonaco`, which already runs exactly once.
 */
export function watchMonacoTheme(): void {
  if (observer) return

  monaco.editor.setTheme(currentMonacoTheme())
  observer = new MutationObserver(() => {
    monaco.editor.setTheme(currentMonacoTheme())
  })
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class']
  })
}
