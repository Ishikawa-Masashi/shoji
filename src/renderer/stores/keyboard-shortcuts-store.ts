import { create } from 'zustand'
import type { KeyboardShortcut, KeyboardShortcutsConfig } from '@/types/settings'
import { DEFAULT_KEYBOARD_SHORTCUTS } from '@/types/settings'
import { isMac } from '@/lib/platform'

interface KeyboardShortcutsState {
  shortcuts: KeyboardShortcutsConfig
  isLoaded: boolean
  /**
   * A chord in progress. Shown in the status bar, because a swallowed keystroke
   * with no feedback reads as the app ignoring you.
   */
  pendingChordLabel: string | null
  setShortcuts: (shortcuts: KeyboardShortcutsConfig) => void
  updateShortcut: (id: string, customKey: string) => void
  resetShortcut: (id: string) => void
  resetAllShortcuts: () => void
}

// Deep clone defaults to avoid mutation
function cloneDefaults(): KeyboardShortcutsConfig {
  const result: KeyboardShortcutsConfig = {}
  for (const [key, shortcut] of Object.entries(DEFAULT_KEYBOARD_SHORTCUTS)) {
    result[key] = { ...shortcut }
  }
  return result
}

export const useKeyboardShortcutsStore = create<KeyboardShortcutsState>((set) => ({
  shortcuts: cloneDefaults(),
  isLoaded: false,
  pendingChordLabel: null,

  setShortcuts: (shortcuts) => set({ shortcuts, isLoaded: true }),

  updateShortcut: (id, customKey) =>
    set((state) => {
      const shortcut = state.shortcuts[id]
      if (!shortcut) return state

      return {
        shortcuts: {
          ...state.shortcuts,
          [id]: {
            ...shortcut,
            customKey: customKey === shortcut.defaultKey ? undefined : customKey
          }
        }
      }
    }),

  resetShortcut: (id) =>
    set((state) => {
      const shortcut = state.shortcuts[id]
      if (!shortcut) return state

      return {
        shortcuts: {
          ...state.shortcuts,
          [id]: {
            ...shortcut,
            customKey: undefined
          }
        }
      }
    }),

  resetAllShortcuts: () => set({ shortcuts: cloneDefaults() })
}))

/**
 * The binding `key` would clash with, if any.
 *
 * A clash is not only an exact duplicate: `ctrl+k` and `ctrl+k ctrl+\\` cannot
 * both work, because the single-chord one fires before the second chord can be
 * pressed. Reporting that here is what keeps the settings UI from letting a
 * user create a binding that silently never fires.
 */
export function findConflictingShortcut(
  shortcuts: KeyboardShortcutsConfig,
  key: string,
  excludeId: string
): KeyboardShortcut | undefined {
  const chords = key.split(' ').filter(Boolean)

  for (const shortcut of Object.values(shortcuts)) {
    if (shortcut.id === excludeId) continue
    const activeKey = shortcut.customKey ?? shortcut.defaultKey
    if (activeKey === key) return shortcut

    // One is a prefix of the other: the shorter always wins, so the longer
    // would be unreachable.
    const otherChords = activeKey.split(' ').filter(Boolean)
    const shared = Math.min(chords.length, otherChords.length)
    if (
      chords.length !== otherChords.length &&
      chords.slice(0, shared).join(' ') === otherChords.slice(0, shared).join(' ')
    ) {
      return shortcut
    }
  }
  return undefined
}

/**
 * The letter or digit a physical key carries, or null for anything else.
 *
 * macOS rewrites `e.key` when Option is held — ⌥L arrives as `¬` — so an
 * alt-bearing binding can never be matched from `e.key`. `e.code` names the
 * physical key regardless of layout or modifier, which is what makes those
 * bindings resolvable at all. Restricted to letters and digits so arrows,
 * punctuation and named keys keep the existing `e.key` handling.
 */
function keyTokenFromCode(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase()
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  return null
}

// Helper: Normalize a keyboard event to our key format.
//
// Modifier tokens (preserved in output):
//   ctrl → Ctrl key on Windows/Linux, or Ctrl key on macOS
//   cmd  → Meta/⌘ key on macOS (only emitted on macOS)
//
// On macOS both modifiers can technically be held simultaneously, but in
// practice users only use one at a time for app shortcuts, so we emit the
// first that matches the platform convention.
export function normalizeKeyEvent(e: KeyboardEvent): string {
  const parts: string[] = []

  // Add modifiers in canonical order: alt → cmd/ctrl → shift
  if (e.altKey) parts.push('alt')

  if (isMac) {
    // macOS: prefer cmd (metaKey) but also track ctrl if only ctrl is held.
    // This lets us distinguish ⌘+K from Ctrl+K on macOS.
    if (e.metaKey) parts.push('cmd')
    else if (e.ctrlKey) parts.push('ctrl')
  } else {
    if (e.ctrlKey) parts.push('ctrl')
    else if (e.metaKey) parts.push('cmd')
  }

  if (e.shiftKey) parts.push('shift')

  // Add the key itself (lowercase). When Option is held, prefer the
  // physical key from e.code — see keyTokenFromCode — since e.key may have
  // been rewritten by the layout into an unrelated character.
  const codeToken = e.altKey ? keyTokenFromCode(e.code) : null
  let key = codeToken ?? e.key.toLowerCase()

  // Handle special keys
  if (key === ' ') key = 'space'
  if (key === 'escape') key = 'esc'

  // Normalize key values for common keys that might have variations
  if (key === '-' || key === '–' || key === '—' || key === '_') key = '-'
  if (key === '=' || key === '+') key = '='

  // Skip if only modifier was pressed
  if (['control', 'alt', 'shift', 'meta'].includes(key)) {
    return parts.join('+')
  }

  parts.push(key)
  return parts.join('+')
}

// Helper: Format a key combination for display
export function formatKeyForDisplay(key: string): string {
  if (!key) return ''

  // A binding may be a chord sequence; each chord is formatted, then joined by
  // a space, so 'ctrl+k ctrl+\\' reads as '⌘K ⌘\\'.
  if (key.includes(' ')) {
    return key.split(' ').filter(Boolean).map(formatKeyForDisplay).join(' ')
  }

  return key
    .split('+')
    .map((part) => {
      switch (part) {
        case 'ctrl':
          // App shortcuts stored as 'ctrl+…' are the primary command modifier;
          // on macOS they fire on ⌘ (matchesShortcut rejects a literal Ctrl),
          // so display ⌘ — not ⌃ — to match the key that actually triggers them.
          return isMac ? '⌘' : 'Ctrl'
        case 'cmd':
          return isMac ? '⌘' : 'Meta'
        case 'alt':
          return isMac ? '⌥' : 'Alt'
        case 'shift':
          return isMac ? '⇧' : 'Shift'
        case 'tab':
          return 'Tab'
        case 'esc':
          return 'Esc'
        case 'space':
          return 'Space'
        case 'pageup':
          return 'PageUp'
        case 'pagedown':
          return 'PageDown'
        default:
          return part.toUpperCase()
      }
    })
    .join(isMac ? '' : '+')
}

/**
 * Swap every `cmd` token for `ctrl` and vice-versa.
 *
 * Modifiers are emitted in the order `alt → cmd/ctrl → shift`, so the command
 * modifier is not always the leading token: ⌘⌥H normalizes to `alt+cmd+h`.
 * Rewriting only a leading token therefore missed every binding that also uses
 * alt, which is why none of them fired on macOS.
 *
 * Splitting on `+` is safe: `normalizeKeyEvent` folds a literal `+` into `=`,
 * and it returns before appending a key when only modifiers are held, so
 * neither `cmd` nor `ctrl` can appear as the key itself.
 */
function swapCommandModifier(key: string): string {
  return key
    .split('+')
    .map((part) => (part === 'cmd' ? 'ctrl' : part === 'ctrl' ? 'cmd' : part))
    .join('+')
}

// Helper: Check if a keyboard event matches a shortcut key.
//
// Platform-aware matching:
//   - Config stores keys in 'ctrl+...' format (backward compatible).
//   - On macOS, 'cmd' from normalizeKeyEvent also matches a 'ctrl' config entry.
//   - On Windows/Linux, matching is exact.
export function matchesShortcut(e: KeyboardEvent, shortcutKey: string): boolean {
  // On macOS, Ctrl+... (without ⌘) is the shell passthrough modifier.
  // It must never trigger app shortcuts — only ⌘+... does.
  // This mirrors the passthrough guard in ConnectedTerminal.tsx.
  if (isMac && e.ctrlKey && !e.metaKey) return false

  const normalized = normalizeKeyEvent(e)
  if (normalized === shortcutKey) return true

  if (isMac) return swapCommandModifier(normalized) === shortcutKey

  return false
}

/**
 * The order a keystroke is offered to shortcuts. First match wins.
 *
 * This used to be implicit in the order of an if-chain in WorkspaceLayout,
 * which meant priority could shift by moving a block. Two shortcuts only
 * compete when the user binds both to one key, but that is exactly when the
 * resolution needs to be predictable — and stated somewhere a reader can find.
 *
 * Ids missing from this list still resolve, at the lowest priority, so adding a
 * shortcut cannot silently make it unreachable.
 */
export const SHORTCUT_PRIORITY: readonly string[] = [
  'saveFile',
  'closeTab',
  'toggleFileExplorer',
  'toggleSearch',
  'toggleSourceControl',
  'toggleFiler',
  'sidebarToggle',
  'toggleAgentSidebar',
  'splitPaneRight',
  'splitPaneDown',
  'focusRegionLeft',
  'focusRegionDown',
  'focusRegionUp',
  'focusRegionRight',
  'toggleTerminalPanel',
  'commandPalette',
  'commandPaletteAlt',
  'commandHistory',
  'newFolder',
  'newTerminal',
  'newBrowserTab',
  'nextTerminal',
  'prevTerminal',
  'zoomIn',
  'zoomOut',
  'zoomReset',
  'terminalSearch'
]

/**
 * A binding is one or more chords separated by spaces: `'ctrl+k ctrl+\\'` fires
 * only when ⌘K is followed by ⌘\\. A single chord is just a sequence of one, so
 * every existing binding keeps working unchanged.
 */
export function parseChords(key: string): string[] {
  return key.split(' ').filter(Boolean)
}

function activeKeyOf(shortcut: KeyboardShortcut): string {
  return shortcut.customKey ?? shortcut.defaultKey
}

/** Shortcut ids in the order a keystroke is offered to them. */
function rankedIds(shortcuts: KeyboardShortcutsConfig): string[] {
  return [
    ...SHORTCUT_PRIORITY.filter((id) => id in shortcuts),
    ...Object.keys(shortcuts).filter((id) => !SHORTCUT_PRIORITY.includes(id))
  ]
}

/**
 * What a keystroke did.
 *
 * `pending` means the app consumed the key as the start of a chord and is
 * waiting for the rest. Callers must swallow the event in that case — most of
 * all the terminal, or the first chord of `ctrl+k …` reaches the shell as
 * kill-line.
 */
export type ShortcutResolution =
  | { type: 'matched'; id: string }
  | { type: 'pending'; label: string }
  | { type: 'none' }

interface PendingChord {
  /** How many chords of the candidates have been matched so far. */
  depth: number
  candidateIds: string[]
  /** What has been pressed, for the UI to show while waiting. */
  label: string
}

/**
 * Resolve `e` against `shortcuts`, continuing from `pending` when a chord is
 * part-way through. Pure: the caller decides what to do with the next state,
 * which is what lets the terminal ask "would this be consumed?" without
 * advancing anything.
 */
export function resolveShortcutFrom(
  e: KeyboardEvent,
  shortcuts: KeyboardShortcutsConfig,
  pending: PendingChord | null
): { resolution: ShortcutResolution; pending: PendingChord | null } {
  // Esc abandons a chord in progress, as in VS Code.
  if (pending && normalizeKeyEvent(e) === 'esc') {
    return { resolution: { type: 'pending', label: '' }, pending: null }
  }

  const depth = pending?.depth ?? 0
  const searchIds = pending ? pending.candidateIds : rankedIds(shortcuts)

  const candidates = searchIds.filter((id) => {
    const chords = parseChords(activeKeyOf(shortcuts[id]))
    return chords.length > depth && matchesShortcut(e, chords[depth])
  })

  if (candidates.length === 0) {
    // An unmatched second chord cancels rather than being re-tried as a fresh
    // first chord: firing an unrelated shortcut mid-chord would surprise.
    return { resolution: { type: 'none' }, pending: null }
  }

  // A completed binding wins over a longer one sharing its prefix, so adding a
  // chord can never take an existing single-key shortcut away. The settings UI
  // refuses to create that pair in the first place.
  const completed = candidates.find(
    (id) => parseChords(activeKeyOf(shortcuts[id])).length === depth + 1
  )
  if (completed) {
    return { resolution: { type: 'matched', id: completed }, pending: null }
  }

  const label = [pending?.label, formatKeyForDisplay(normalizeKeyEvent(e))]
    .filter(Boolean)
    .join(' ')
  return {
    resolution: { type: 'pending', label },
    pending: { depth: depth + 1, candidateIds: candidates, label }
  }
}

/**
 * Chord state lives outside the store's reducer because two callers consult it
 * per keystroke — the terminal asks whether the app owns the key, then the
 * workspace handler consumes it — and only the second may advance it.
 */
let pendingChord: PendingChord | null = null

/** Advance the chord state and report what the keystroke did. */
export function resolveShortcut(
  e: KeyboardEvent,
  shortcuts: KeyboardShortcutsConfig
): ShortcutResolution {
  const { resolution, pending } = resolveShortcutFrom(e, shortcuts, pendingChord)
  pendingChord = pending
  useKeyboardShortcutsStore.setState({ pendingChordLabel: pending?.label ?? null })
  return resolution
}

/**
 * Would this keystroke be consumed by the app? Does not advance the chord.
 * Used by the terminal, which sees the event before the workspace handler.
 */
export function peekShortcut(
  e: KeyboardEvent,
  shortcuts: KeyboardShortcutsConfig
): boolean {
  const { resolution } = resolveShortcutFrom(e, shortcuts, pendingChord)
  // While a chord is open every key belongs to the app, including the one that
  // cancels it — otherwise the cancelling key also reaches the shell.
  return pendingChord !== null || resolution.type !== 'none'
}

/** Drop a chord in progress, e.g. when focus leaves the window. */
export function cancelPendingChord(): void {
  if (!pendingChord) return
  pendingChord = null
  useKeyboardShortcutsStore.setState({ pendingChordLabel: null })
}

export function usePendingChordLabel(): string | null {
  return useKeyboardShortcutsStore((state) => state.pendingChordLabel)
}
