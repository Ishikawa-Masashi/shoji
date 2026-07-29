import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { DEFAULT_LANGUAGE, SUPPORTED_LANGUAGES } from './config'
import enCommon from './locales/en/common.json'
import enFiler from './locales/en/filer.json'
import enGit from './locales/en/git.json'
import enSettings from './locales/en/settings.json'
import jaCommon from './locales/ja/common.json'
import jaFiler from './locales/ja/filer.json'
import jaGit from './locales/ja/git.json'
import jaSettings from './locales/ja/settings.json'

export const defaultNS = 'common'

export const resources = {
  en: { common: enCommon, filer: enFiler, git: enGit, settings: enSettings },
  ja: { common: jaCommon, filer: jaFiler, git: jaGit, settings: jaSettings }
} as const

// Initialize synchronously at import time with the default language so `t()`
// works during the first render. The effective language is applied afterwards
// by useSyncLanguage once the OS locale and persisted setting are known.
void i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: SUPPORTED_LANGUAGES,
  defaultNS,
  ns: ['common', 'filer', 'git', 'settings'],
  interpolation: { escapeValue: false }, // React already escapes values
  returnNull: false,
  // The app has no Suspense boundary around it; resources are bundled and load
  // synchronously, so never suspend rendering on translation loads.
  react: { useSuspense: false }
})

export default i18n
