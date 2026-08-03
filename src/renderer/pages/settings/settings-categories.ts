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
  | 'agent'
  | 'updates'
  | 'reset'

export type SettingsCategoryId = ProjectSettingsSection | AppSettingsSection

/**
 * A discriminated union so the scope and the id cannot disagree: moving a
 * section between scopes without updating its id type is a compile error, not
 * a page that silently renders nothing.
 */
export type SettingsCategory =
  | { scope: 'project'; id: ProjectSettingsSection; labelKey: string }
  | { scope: 'app'; id: AppSettingsSection; labelKey: string }

export const SETTINGS_CATEGORIES: SettingsCategory[] = [
  { id: 'general', scope: 'project', labelKey: 'categories.general' },
  { id: 'env', scope: 'project', labelKey: 'categories.env' },
  { id: 'shell', scope: 'project', labelKey: 'categories.shell' },
  { id: 'language', scope: 'app', labelKey: 'categories.language' },
  {
    id: 'terminal-appearance',
    scope: 'app',
    labelKey: 'categories.terminalAppearance',
  },
  {
    id: 'default-shell',
    scope: 'app',
    labelKey: 'categories.defaultShell',
  },
  {
    id: 'terminal-behavior',
    scope: 'app',
    labelKey: 'categories.terminalBehavior',
  },
  {
    id: 'project-defaults',
    scope: 'app',
    labelKey: 'categories.projectDefaults',
  },
  { id: 'shortcuts', scope: 'app', labelKey: 'categories.shortcuts' },
  { id: 'agent', scope: 'app', labelKey: 'categories.agent' },
  { id: 'updates', scope: 'app', labelKey: 'categories.updates' },
  { id: 'reset', scope: 'app', labelKey: 'categories.reset' }
]

export const DEFAULT_SETTINGS_CATEGORY: SettingsCategoryId = 'general'

/** The category a `?category=` query param names, or the default when unknown. */
export function resolveCategory(value: string | null): SettingsCategoryId {
  const match = SETTINGS_CATEGORIES.find((category) => category.id === value)
  return match ? match.id : DEFAULT_SETTINGS_CATEGORY
}

/** The category entry for an id — always present, ids come from this list. */
export function findCategory(id: SettingsCategoryId): SettingsCategory {
  return (
    SETTINGS_CATEGORIES.find((category) => category.id === id) ?? SETTINGS_CATEGORIES[0]
  )
}

/**
 * Route to a settings category. Callers get the id checked, so renaming a
 * category is a compile error rather than a link that silently lands on the
 * default page.
 */
export function settingsPath(category: SettingsCategoryId): string {
  return `/settings?category=${category}`
}
