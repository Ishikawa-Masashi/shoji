/**
 * Settings used to be two routes with near-synonymous names — "Settings"
 * (project-scoped) and "Preferences" (app-scoped) — each with its own title-bar
 * icon. Nothing in either name said which held what. They are now one screen
 * whose left nav states the scope explicitly and lists what lives under it.
 */
export type SettingsScope = 'project' | 'app'

/** Sections of the project-scoped page. */
export type ProjectSettingsSection = 'general' | 'env' | 'shell'

/** Sections of the app-scoped page. */
export type AppSettingsSection =
  | 'language'
  | 'terminal-appearance'
  | 'default-shell'
  | 'terminal-behavior'
  | 'project-defaults'
  | 'shortcuts'
  | 'updates'
  | 'reset'

export type SettingsCategoryId = ProjectSettingsSection | AppSettingsSection

export interface SettingsCategory {
  id: SettingsCategoryId
  scope: SettingsScope
  /** i18n key under the `settings` namespace, `categories.<id>`. */
  labelKey: string
  /** English fallback, used until the namespace is fully translated. */
  label: string
}

export const SETTINGS_CATEGORIES: SettingsCategory[] = [
  { id: 'general', scope: 'project', labelKey: 'categories.general', label: 'General' },
  { id: 'env', scope: 'project', labelKey: 'categories.env', label: 'Environment Variables' },
  { id: 'shell', scope: 'project', labelKey: 'categories.shell', label: 'Shell' },
  { id: 'language', scope: 'app', labelKey: 'categories.language', label: 'Language' },
  {
    id: 'terminal-appearance',
    scope: 'app',
    labelKey: 'categories.terminalAppearance',
    label: 'Terminal Appearance'
  },
  {
    id: 'default-shell',
    scope: 'app',
    labelKey: 'categories.defaultShell',
    label: 'Default Shell'
  },
  {
    id: 'terminal-behavior',
    scope: 'app',
    labelKey: 'categories.terminalBehavior',
    label: 'Terminal Behavior'
  },
  {
    id: 'project-defaults',
    scope: 'app',
    labelKey: 'categories.projectDefaults',
    label: 'New Project Defaults'
  },
  { id: 'shortcuts', scope: 'app', labelKey: 'categories.shortcuts', label: 'Keyboard Shortcuts' },
  { id: 'updates', scope: 'app', labelKey: 'categories.updates', label: 'Updates' },
  { id: 'reset', scope: 'app', labelKey: 'categories.reset', label: 'Reset Settings' }
]

export const DEFAULT_SETTINGS_CATEGORY: SettingsCategoryId = 'general'

/** The category a `?category=` query param names, or the default when unknown. */
export function resolveCategory(value: string | null): SettingsCategoryId {
  const match = SETTINGS_CATEGORIES.find((category) => category.id === value)
  return match ? match.id : DEFAULT_SETTINGS_CATEGORY
}

export function getScope(id: SettingsCategoryId): SettingsScope {
  return SETTINGS_CATEGORIES.find((category) => category.id === id)?.scope ?? 'project'
}
