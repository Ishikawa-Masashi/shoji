/**
 * i18n configuration shared between the i18next instance, the settings store,
 * and the language selector. Kept free of the i18next runtime so it can be
 * imported from anywhere (including pure type modules) without cycles.
 */

/** Languages the app actually ships translations for. */
export const SUPPORTED_LANGUAGES = ['en', 'ja'] as const
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number]

/**
 * What the user picked in settings. `system` follows the OS locale; the others
 * pin a specific language regardless of the OS.
 */
export type LanguagePreference = 'system' | SupportedLanguage

export const DEFAULT_LANGUAGE: SupportedLanguage = 'en'

/** Human-readable names for the language selector, shown in each own language. */
export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  ja: '日本語'
}

function isSupported(lang: string): lang is SupportedLanguage {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(lang)
}

/**
 * Narrow an OS locale (e.g. "ja-JP", "en-US") to a supported language, falling
 * back to the default when the OS language is not one we translate.
 */
export function osLocaleToLanguage(osLocale: string | null | undefined): SupportedLanguage {
  if (!osLocale) return DEFAULT_LANGUAGE
  const primary = osLocale.toLowerCase().split(/[-_]/)[0]
  return isSupported(primary) ? primary : DEFAULT_LANGUAGE
}

/**
 * Resolve the effective language from the user's preference and the detected OS
 * locale. `system` defers to the OS; an explicit choice always wins.
 */
export function resolveLanguage(
  preference: LanguagePreference,
  osLocale: string | null | undefined
): SupportedLanguage {
  if (preference === 'system') return osLocaleToLanguage(osLocale)
  return isSupported(preference) ? preference : DEFAULT_LANGUAGE
}
