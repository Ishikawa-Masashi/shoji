import { describe, it, expect, vi } from 'vitest'

// jsdom reports an empty navigator.platform, so `isMac` is false for every test
// in this project. The macOS matching rules — the command-modifier alias and the
// Ctrl passthrough guard — therefore have no coverage unless the platform module
// is forced. vi.mock is hoisted per file, which is why these cases live here
// rather than beside the platform-agnostic ones.
vi.mock('@/lib/platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/platform')>()),
  isMac: true
}))

const { normalizeKeyEvent, matchesShortcut } = await import('./keyboard-shortcuts-store')

function press(init: KeyboardEventInit & { key: string }): KeyboardEvent {
  return new KeyboardEvent('keydown', init)
}

describe('matchesShortcut on macOS', () => {
  it('aliases the command modifier when it is not the leading token', () => {
    const event = press({ key: 'h', altKey: true, metaKey: true })
    expect(normalizeKeyEvent(event)).toBe('alt+cmd+h')
    expect(matchesShortcut(event, 'alt+ctrl+h')).toBe(true)
  })

  it('aliases the command modifier as the leading token', () => {
    expect(matchesShortcut(press({ key: 'k', metaKey: true }), 'ctrl+k')).toBe(true)
  })

  it('keeps Ctrl free for the shell, even combined with alt', () => {
    expect(matchesShortcut(press({ key: 'h', altKey: true, ctrlKey: true }), 'alt+ctrl+h')).toBe(false)
    expect(matchesShortcut(press({ key: 'k', ctrlKey: true }), 'ctrl+k')).toBe(false)
  })

  it('does not match a different key', () => {
    expect(matchesShortcut(press({ key: 'j', altKey: true, metaKey: true }), 'alt+ctrl+h')).toBe(false)
  })
})

describe('matchesShortcut with real macOS Option key events', () => {
  // macOS rewrites e.key when Option is held: the character produced depends
  // on the keyboard layout, but on a US layout ⌥L delivers '¬'. This is
  // measured ground truth from the running app (see the bug report), not a
  // guess — jsdom's hand-built events (key: 'h', altKey: true) never exercise
  // this because jsdom does not emulate keyboard layouts. e.code is what
  // survives: it names the physical key regardless of what Option did to e.key.
  // The characters below are the shipped region moves as a US-layout Mac
  // actually delivers them: ⌥ held, no command modifier, e.key replaced by the
  // character the layout produces. The exact character is layout-dependent (a
  // Polish or Dvorak layout would produce something else); what matters is that
  // e.key is not the plain letter, and e.code names the physical key.
  it.each([
    ['¬', 'KeyL', 'alt+l'],
    ['˙', 'KeyH', 'alt+h'],
    ['∆', 'KeyJ', 'alt+j'],
    ['˚', 'KeyK', 'alt+k']
  ])('resolves a real ⌥ press delivering %s to %s', (key, code, binding) => {
    const event = press({ key, code, altKey: true })

    expect(normalizeKeyEvent(event)).toBe(binding)
    expect(matchesShortcut(event, binding)).toBe(true)
  })

  it('keeps ⌥ separate from ⌘⌥, which the app menu owns', () => {
    // ⌘⌥H is "Hide Others" and never reaches the webview; the shipped bindings
    // avoid it by leaving the command modifier out. A ⌘⌥ press must therefore
    // not satisfy an ⌥-only binding.
    const event = press({ key: '˙', code: 'KeyH', altKey: true, metaKey: true })

    expect(normalizeKeyEvent(event)).toBe('alt+cmd+h')
    expect(matchesShortcut(event, 'alt+h')).toBe(false)
  })

  it('still aliases the command modifier past a leading alt', () => {
    // Nothing ships in this shape any more, but a user can still record ⌘⌥H
    // from the settings UI, and it has to resolve when they do.
    const event = press({ key: '˙', code: 'KeyH', altKey: true, metaKey: true })

    expect(matchesShortcut(event, 'alt+ctrl+h')).toBe(true)
  })

  it('still resolves a non-alt binding from e.key when code names a different physical key', () => {
    // A user on a layout where the physical KeyZ key types 'w' (e.g. some
    // non-QWERTY layouts) must still get 'w' for a plain, non-alt binding —
    // the code-based path is scoped to altKey only, so e.key still drives
    // everything else.
    const event = press({ key: 'w', code: 'KeyZ', metaKey: true })
    expect(normalizeKeyEvent(event)).toBe('cmd+w')
  })
})
