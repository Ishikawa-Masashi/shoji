import { useEffect, useState } from 'react'
import i18n from '@/i18n'
import { resolveLanguage } from '@/i18n/config'
import { getOsLocale } from '@/lib/locale-api'
import { useAppSettingsStore } from '@/stores/app-settings-store'

/**
 * Keeps the active i18next language in sync with the user's `language` setting
 * and the OS locale. Mount once near the app root.
 *
 * The OS locale is read once; the effective language is (re)applied whenever the
 * preference changes, so switching the setting updates the UI live.
 */
export function useSyncLanguage(): void {
  const preference = useAppSettingsStore((state) => state.settings.language)
  const [osLocale, setOsLocale] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    let active = true
    void getOsLocale().then((detected) => {
      if (active) setOsLocale(detected)
    })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    // Wait until the OS locale has been resolved so a `system` preference maps
    // to the right language on the first apply.
    if (osLocale === undefined) return
    const language = resolveLanguage(preference, osLocale)
    if (i18n.language !== language) {
      void i18n.changeLanguage(language)
    }
  }, [preference, osLocale])
}
