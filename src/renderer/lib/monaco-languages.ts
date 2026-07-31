/**
 * Translate the app's language ids into Monaco's.
 *
 * `detectLanguage` (editor-store) and Monaco's language registry are two
 * separate id spaces that mostly overlap. This is the seam between them: ids
 * Monaco does not register are mapped to plain text explicitly, so a missing
 * language degrades visibly here rather than silently inside Monaco.
 */

/** Monaco's id for "no highlighting". */
const PLAIN_TEXT = 'plaintext'

/**
 * App ids with no Monaco language behind them. Listing them keeps the gap
 * documented — Monaco ships no TOML grammar, so `.toml` files render as text.
 */
const UNSUPPORTED = new Set(['toml'])

export function toMonacoLanguage(language: string | undefined): string {
  if (!language || UNSUPPORTED.has(language)) return PLAIN_TEXT
  return language
}
