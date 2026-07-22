import { locale } from '@tauri-apps/plugin-os'

/**
 * Best-effort OS locale string (e.g. "ja-JP", "en-US").
 *
 * Uses the Tauri OS plugin when running in the desktop app, and falls back to
 * the browser language in dev/test where the plugin is unavailable. Returns
 * null when nothing can be determined.
 */
export async function getOsLocale(): Promise<string | null> {
  try {
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      return await locale()
    }
  } catch {
    // Fall through to the browser language below.
  }
  return typeof navigator !== 'undefined' ? navigator.language : null
}
