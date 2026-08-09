import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  useKeyboardShortcutsStore,
  findConflictingShortcut,
  normalizeKeyEvent,
  formatKeyForDisplay,
  matchesShortcut,
  resolveShortcut,
  resolveShortcutFrom,
  peekShortcut,
  cancelPendingChord,
  parseChords,
  SHORTCUT_PRIORITY
} from './keyboard-shortcuts-store'
import { DEFAULT_KEYBOARD_SHORTCUTS } from '@/types/settings'

describe('keyboard-shortcuts-store', () => {
  beforeEach(() => {
    // Reset store to initial state before each test
    const defaults: Record<string, typeof DEFAULT_KEYBOARD_SHORTCUTS[keyof typeof DEFAULT_KEYBOARD_SHORTCUTS]> = {}
    for (const [key, shortcut] of Object.entries(DEFAULT_KEYBOARD_SHORTCUTS)) {
      defaults[key] = { ...shortcut }
    }
    useKeyboardShortcutsStore.setState({
      shortcuts: defaults,
      isLoaded: false
    })
  })

  describe('initial state', () => {
    it('should have all default shortcuts', () => {
      const { shortcuts } = useKeyboardShortcutsStore.getState()
      expect(Object.keys(shortcuts).length).toBe(Object.keys(DEFAULT_KEYBOARD_SHORTCUTS).length)
    })

    it('should include sidebar toggle shortcut defaults', () => {
      const { shortcuts } = useKeyboardShortcutsStore.getState()
      expect(shortcuts.sidebarToggle.defaultKey).toBe('ctrl+b')
      expect(shortcuts.sidebarToggle.customKey).toBeUndefined()
    })

    it('should have commandPalette shortcut with default key', () => {
      const { shortcuts } = useKeyboardShortcutsStore.getState()
      expect(shortcuts.commandPalette.defaultKey).toBe('ctrl+k')
      expect(shortcuts.commandPalette.customKey).toBeUndefined()
    })

    it('should have isLoaded as false initially', () => {
      const { isLoaded } = useKeyboardShortcutsStore.getState()
      expect(isLoaded).toBe(false)
    })
  })

  describe('updateShortcut', () => {
    it('should update customKey for a shortcut', () => {
      const { updateShortcut } = useKeyboardShortcutsStore.getState()

      updateShortcut('commandPalette', 'ctrl+j')

      const { shortcuts } = useKeyboardShortcutsStore.getState()
      expect(shortcuts.commandPalette.customKey).toBe('ctrl+j')
      expect(shortcuts.commandPalette.defaultKey).toBe('ctrl+k') // unchanged
    })

    it('should clear customKey when set to same as default', () => {
      const { updateShortcut } = useKeyboardShortcutsStore.getState()

      // First set a custom key
      updateShortcut('commandPalette', 'ctrl+j')
      expect(useKeyboardShortcutsStore.getState().shortcuts.commandPalette.customKey).toBe('ctrl+j')

      // Then set it back to default
      updateShortcut('commandPalette', 'ctrl+k')
      expect(useKeyboardShortcutsStore.getState().shortcuts.commandPalette.customKey).toBeUndefined()
    })

    it('should not affect other shortcuts when updating one', () => {
      const { updateShortcut } = useKeyboardShortcutsStore.getState()

      updateShortcut('commandPalette', 'ctrl+j')

      const { shortcuts } = useKeyboardShortcutsStore.getState()
      expect(shortcuts.terminalSearch.customKey).toBeUndefined()
      expect(shortcuts.terminalSearch.defaultKey).toBe('ctrl+f')
    })
  })

  describe('resetShortcut', () => {
    it('should reset a single shortcut to default', () => {
      const { updateShortcut, resetShortcut } = useKeyboardShortcutsStore.getState()

      // Set custom key
      updateShortcut('commandPalette', 'ctrl+j')
      expect(useKeyboardShortcutsStore.getState().shortcuts.commandPalette.customKey).toBe('ctrl+j')

      // Reset it
      resetShortcut('commandPalette')
      expect(useKeyboardShortcutsStore.getState().shortcuts.commandPalette.customKey).toBeUndefined()
    })

    it('should not affect other shortcuts when resetting one', () => {
      const { updateShortcut, resetShortcut } = useKeyboardShortcutsStore.getState()

      // Set custom keys for two shortcuts
      updateShortcut('commandPalette', 'ctrl+j')
      updateShortcut('terminalSearch', 'ctrl+g')

      // Reset only one
      resetShortcut('commandPalette')

      const { shortcuts } = useKeyboardShortcutsStore.getState()
      expect(shortcuts.commandPalette.customKey).toBeUndefined()
      expect(shortcuts.terminalSearch.customKey).toBe('ctrl+g')
    })
  })

  describe('resetAllShortcuts', () => {
    it('should reset all shortcuts to defaults', () => {
      const { updateShortcut, resetAllShortcuts } = useKeyboardShortcutsStore.getState()

      // Set custom keys for multiple shortcuts
      updateShortcut('commandPalette', 'ctrl+j')
      updateShortcut('terminalSearch', 'ctrl+g')
      updateShortcut('newFolder', 'ctrl+m')

      // Reset all
      resetAllShortcuts()

      const { shortcuts } = useKeyboardShortcutsStore.getState()
      expect(shortcuts.commandPalette.customKey).toBeUndefined()
      expect(shortcuts.terminalSearch.customKey).toBeUndefined()
      expect(shortcuts.newFolder.customKey).toBeUndefined()
    })
  })

  describe('setShortcuts', () => {
    it('should replace all shortcuts and set isLoaded to true', () => {
      const newShortcuts = { ...DEFAULT_KEYBOARD_SHORTCUTS }
      newShortcuts.commandPalette = { ...newShortcuts.commandPalette, customKey: 'ctrl+j' }

      const { setShortcuts } = useKeyboardShortcutsStore.getState()
      setShortcuts(newShortcuts)

      const { shortcuts, isLoaded } = useKeyboardShortcutsStore.getState()
      expect(shortcuts.commandPalette.customKey).toBe('ctrl+j')
      expect(isLoaded).toBe(true)
    })
  })
})

describe('findConflictingShortcut', () => {
  it('should find a conflicting shortcut', () => {
    const shortcuts = { ...DEFAULT_KEYBOARD_SHORTCUTS }

    // Try to set terminalSearch to same key as commandPalette
    const conflict = findConflictingShortcut(shortcuts, 'ctrl+k', 'terminalSearch')
    expect(conflict).toBeDefined()
    expect(conflict?.id).toBe('commandPalette')
  })

  it('should not find conflict for same shortcut', () => {
    const shortcuts = { ...DEFAULT_KEYBOARD_SHORTCUTS }

    // Setting commandPalette to its own key should not conflict
    const conflict = findConflictingShortcut(shortcuts, 'ctrl+k', 'commandPalette')
    expect(conflict).toBeUndefined()
  })

  it('should not find conflict for unique key', () => {
    const shortcuts = { ...DEFAULT_KEYBOARD_SHORTCUTS }

    const conflict = findConflictingShortcut(shortcuts, 'ctrl+m', 'commandPalette')
    expect(conflict).toBeUndefined()
  })

  it('should find conflict with customKey', () => {
    const shortcuts = { ...DEFAULT_KEYBOARD_SHORTCUTS }
    shortcuts.terminalSearch = { ...shortcuts.terminalSearch, customKey: 'ctrl+j' }

    const conflict = findConflictingShortcut(shortcuts, 'ctrl+j', 'commandPalette')
    expect(conflict).toBeDefined()
    expect(conflict?.id).toBe('terminalSearch')
  })
})

describe('normalizeKeyEvent', () => {
  it('should normalize a simple ctrl+key combination', () => {
    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })
    expect(normalizeKeyEvent(event)).toBe('ctrl+k')
  })

  it('should normalize ctrl+shift combination', () => {
    const event = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, shiftKey: true })
    expect(normalizeKeyEvent(event)).toBe('ctrl+shift+p')
  })

  it('should handle Tab key', () => {
    const event = new KeyboardEvent('keydown', { key: 'Tab', ctrlKey: true })
    expect(normalizeKeyEvent(event)).toBe('ctrl+tab')
  })

  it('should handle meta key as cmd', () => {
    // metaKey produces 'cmd' token on all platforms (normalized output)
    const event = new KeyboardEvent('keydown', { key: 'k', metaKey: true })
    const normalized = normalizeKeyEvent(event)
    // On non-macOS (test env), metaKey → 'cmd' (secondary modifier)
    // On macOS, metaKey → 'cmd' (primary modifier)
    expect(normalized).toBe('cmd+k')
  })
})

describe('formatKeyForDisplay', () => {
  it('should format ctrl+k for display', () => {
    // Platform-dependent, but should contain the key
    const result = formatKeyForDisplay('ctrl+k')
    expect(result).toContain('K')
  })

  it('should format ctrl+shift+p for display', () => {
    const result = formatKeyForDisplay('ctrl+shift+p')
    expect(result).toContain('P')
  })

  it('should handle empty string', () => {
    expect(formatKeyForDisplay('')).toBe('')
  })

  it('should format ctrl+pagedown for display', () => {
    const result = formatKeyForDisplay('ctrl+pagedown')
    expect(result).toContain('PageDown')
  })
})

describe('matchesShortcut', () => {
  it('should match a simple shortcut', () => {
    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })
    expect(matchesShortcut(event, 'ctrl+k')).toBe(true)
  })

  it('should not match different key', () => {
    const event = new KeyboardEvent('keydown', { key: 'j', ctrlKey: true })
    expect(matchesShortcut(event, 'ctrl+k')).toBe(false)
  })

  it('should not match missing modifier', () => {
    const event = new KeyboardEvent('keydown', { key: 'k' })
    expect(matchesShortcut(event, 'ctrl+k')).toBe(false)
  })

  it('should match with shift modifier', () => {
    const event = new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, shiftKey: true })
    expect(matchesShortcut(event, 'ctrl+shift+p')).toBe(true)
  })

  it('should match cmd+k against ctrl+k on macOS (alias)', async () => {
    const { isMac: currentIsMac } = await import('@/lib/platform')
    if (!currentIsMac) {
      // Non-macOS: cmd+k does NOT alias to ctrl+k
      const event = new KeyboardEvent('keydown', { key: 'k', metaKey: true })
      expect(normalizeKeyEvent(event)).toBe('cmd+k')
      expect(matchesShortcut(event, 'ctrl+k')).toBe(false)
      return
    }
    // macOS: cmd+k should alias to ctrl+k
    const event = new KeyboardEvent('keydown', { key: 'k', metaKey: true })
    expect(normalizeKeyEvent(event)).toBe('cmd+k')
    expect(matchesShortcut(event, 'ctrl+k')).toBe(true)
  })

  it('should reject ctrl+k on macOS (shell passthrough guard)', async () => {
    const { isMac: currentIsMac } = await import('@/lib/platform')
    if (!currentIsMac) {
      // Non-macOS: ctrl+k matches ctrl+k normally
      const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })
      expect(matchesShortcut(event, 'ctrl+k')).toBe(true)
      return
    }
    // macOS: ctrl+k must NOT match — reserved for shell passthrough
    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })
    expect(matchesShortcut(event, 'ctrl+k')).toBe(false)
  })

  it('should match ctrl+k against ctrl+k directly (non-macOS)', async () => {
    const { isMac: currentIsMac } = await import('@/lib/platform')
    if (currentIsMac) return // tested in shell passthrough guard test
    const event = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })
    expect(matchesShortcut(event, 'ctrl+k')).toBe(true)
  })

  it('should match cmd+alt+h against alt+ctrl+h on macOS (alias past a leading alt)', async () => {
    const { isMac: currentIsMac } = await import('@/lib/platform')
    // key/code modelled on a real macOS Option press: holding Option rewrites
    // e.key into a layout-dependent character (⌥H → '˙' on a US layout), never
    // the plain letter, while e.code still names the physical key pressed.
    const event = new KeyboardEvent('keydown', { key: '˙', code: 'KeyH', altKey: true, metaKey: true })
    // Modifiers are emitted alt → cmd/ctrl → shift, so the command modifier is
    // not the leading token here.
    expect(normalizeKeyEvent(event)).toBe('alt+cmd+h')
    expect(matchesShortcut(event, 'alt+ctrl+h')).toBe(currentIsMac)
  })

  it('should keep matching alt+ctrl+h literally off macOS', async () => {
    const { isMac: currentIsMac } = await import('@/lib/platform')
    // Non-macOS: alt+ctrl does not rewrite e.key, so the plain letter is what
    // a real browser delivers here; code is included for realism regardless.
    const event = new KeyboardEvent('keydown', { key: 'h', code: 'KeyH', altKey: true, ctrlKey: true })
    // On macOS a bare Ctrl is the shell passthrough modifier and must not fire.
    expect(matchesShortcut(event, 'alt+ctrl+h')).toBe(!currentIsMac)
  })
})


describe('resolveShortcut', () => {
  beforeEach(() => {
    cancelPendingChord()
    // This suite customises bindings, so each test starts from the defaults.
    useKeyboardShortcutsStore.setState({
      shortcuts: Object.fromEntries(
        Object.entries(DEFAULT_KEYBOARD_SHORTCUTS).map(([id, shortcut]) => [
          id,
          { ...shortcut }
        ])
      ),
      isLoaded: false
    })
  })

  // Platform-independent: metaKey normalises to 'cmd', which matches the
  // stored 'ctrl+…' on macOS and is aliased on other platforms via ctrlKey.
  function press(key: string, extra: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key, ctrlKey: true, metaKey: true, ...extra })
  }

  it('names the shortcut a keystroke triggers', () => {
    const { shortcuts } = useKeyboardShortcutsStore.getState()

    expect(resolveShortcut(press('k'), shortcuts)).toEqual({
      type: 'matched',
      id: 'commandPalette'
    })
    expect(resolveShortcut(press('s'), shortcuts)).toEqual({
      type: 'matched',
      id: 'saveFile'
    })
    expect(resolveShortcut(press('b'), shortcuts)).toEqual({
      type: 'matched',
      id: 'sidebarToggle'
    })
  })

  it('returns null for a key no shortcut claims', () => {
    const { shortcuts } = useKeyboardShortcutsStore.getState()

    expect(
      resolveShortcut(new KeyboardEvent('keydown', { key: 'q' }), shortcuts).type
    ).toBe('none')
  })

  it('honours a customised key instead of the default', () => {
    useKeyboardShortcutsStore.getState().updateShortcut('newFolder', 'ctrl+shift+m')
    const { shortcuts } = useKeyboardShortcutsStore.getState()

    expect(resolveShortcut(press('m', { shiftKey: true }), shortcuts)).toEqual({
      type: 'matched',
      id: 'newFolder'
    })
    // The default no longer resolves to it
    expect(resolveShortcut(press('n'), shortcuts)).not.toEqual({
      type: 'matched',
      id: 'newFolder'
    })
  })

  it('resolves a contested key by declared priority, not object order', () => {
    // Two shortcuts on one key is a user-config mistake, but it must resolve
    // the same way every time.
    useKeyboardShortcutsStore.getState().updateShortcut('commandHistory', 'ctrl+s')
    const { shortcuts } = useKeyboardShortcutsStore.getState()

    // saveFile precedes commandHistory in SHORTCUT_PRIORITY
    expect(SHORTCUT_PRIORITY.indexOf('saveFile')).toBeLessThan(
      SHORTCUT_PRIORITY.indexOf('commandHistory')
    )
    expect(resolveShortcut(press('s'), shortcuts)).toEqual({
      type: 'matched',
      id: 'saveFile'
    })
  })

  it('still resolves a shortcut that is not in the priority list', () => {
    const shortcuts = {
      ...useKeyboardShortcutsStore.getState().shortcuts,
      somethingNew: {
        id: 'somethingNew',
        label: 'Something New',
        description: '',
        defaultKey: 'ctrl+shift+y'
      }
    }

    // Adding a shortcut must not make it silently unreachable
    expect(resolveShortcut(press('y', { shiftKey: true }), shortcuts)).toEqual({
      type: 'matched',
      id: 'somethingNew'
    })
  })

  it('agrees with matchesShortcut, which the terminal passthrough relies on', () => {
    const { shortcuts } = useKeyboardShortcutsStore.getState()
    const event = press('j')

    expect(resolveShortcut(event, shortcuts)).toEqual({
      type: 'matched',
      id: 'toggleTerminalPanel'
    })
    expect(matchesShortcut(event, 'ctrl+j')).toBe(true)
  })

  it.each([
    ['h', 'KeyH', 'focusRegionLeft'],
    ['j', 'KeyJ', 'focusRegionDown'],
    ['k', 'KeyK', 'focusRegionUp'],
    ['l', 'KeyL', 'focusRegionRight']
  ])(
    'resolves alt+%s from the shipped defaults to %s',
    (key, code, id) => {
      // Against DEFAULT_KEYBOARD_SHORTCUTS rather than a hand-written map, so
      // this fails if the stored form ever stops matching what
      // normalizeKeyEvent emits. A default written in a form the normalizer
      // never produces would leave the shortcut permanently unreachable while
      // every mock-based test stayed green.
      //
      // No command modifier: these are ⌥-only, so the event must carry alt and
      // nothing else. code is included because normalizeKeyEvent prefers it
      // whenever altKey is held (macOS rewrites e.key under Option); this test
      // runs with isMac false, where alt does not rewrite the key, so key and
      // code agree here, and the macOS rewrite is covered separately in
      // keyboard-shortcuts-store.macos.test.ts.
      const { shortcuts } = useKeyboardShortcutsStore.getState()
      const event = new KeyboardEvent('keydown', { key, code, altKey: true })

      expect(resolveShortcut(event, shortcuts)).toEqual({ type: 'matched', id })
    }
  )

  it('leaves ⌥ off the command-modifier shortcuts it sits next to', () => {
    // ⌘J is the terminal panel and ⌥J is a region move: one modifier apart, so
    // a normalizer that dropped alt would silently reroute one to the other.
    const { shortcuts } = useKeyboardShortcutsStore.getState()

    expect(resolveShortcut(press('j'), shortcuts)).toEqual({
      type: 'matched',
      id: 'toggleTerminalPanel'
    })
    expect(
      resolveShortcut(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', altKey: true }), shortcuts)
    ).toEqual({ type: 'matched', id: 'focusRegionDown' })
  })
})

describe('chords', () => {
  const shortcuts = {
    splitRight: {
      id: 'splitRight',
      label: 'Split Right',
      description: '',
      defaultKey: 'ctrl+k ctrl+\\'
    },
    splitDown: {
      id: 'splitDown',
      label: 'Split Down',
      description: '',
      defaultKey: 'ctrl+k ctrl+-'
    },
    // Shares nothing with the chord prefix
    save: { id: 'save', label: 'Save', description: '', defaultKey: 'ctrl+s' }
  }

  function press(key: string, extra: KeyboardEventInit = {}): KeyboardEvent {
    return new KeyboardEvent('keydown', { key, ctrlKey: true, metaKey: true, ...extra })
  }

  function step(e: KeyboardEvent, pending: Parameters<typeof resolveShortcutFrom>[2]) {
    return resolveShortcutFrom(e, shortcuts, pending)
  }

  beforeEach(() => {
    cancelPendingChord()
  })

  it('splits a binding into its chords', () => {
    expect(parseChords('ctrl+k ctrl+\\')).toEqual(['ctrl+k', 'ctrl+\\'])
    // A plain binding is a sequence of one, so nothing else has to special-case it
    expect(parseChords('ctrl+s')).toEqual(['ctrl+s'])
  })

  it('waits after the first chord instead of firing', () => {
    const first = step(press('k'), null)

    expect(first.resolution.type).toBe('pending')
    expect(first.pending?.depth).toBe(1)
  })

  it('fires the binding whose second chord arrives', () => {
    const first = step(press('k'), null)
    const second = step(press('\\'), first.pending)

    expect(second.resolution).toEqual({ type: 'matched', id: 'splitRight' })
    expect(second.pending).toBeNull()
  })

  it('tells apart two bindings that share a prefix', () => {
    const first = step(press('k'), null)
    const second = step(press('-'), first.pending)

    expect(second.resolution).toEqual({ type: 'matched', id: 'splitDown' })
  })

  it('cancels on a second chord that matches nothing, without firing it', () => {
    const first = step(press('k'), null)
    const second = step(press('s'), first.pending)

    // ctrl+s is a real binding, but mid-chord it cancels rather than saving —
    // firing an unrelated action here would surprise
    expect(second.resolution.type).toBe('none')
    expect(second.pending).toBeNull()
  })

  it('abandons the chord on Esc', () => {
    const first = step(press('k'), null)
    const escaped = step(new KeyboardEvent('keydown', { key: 'Escape' }), first.pending)

    expect(escaped.pending).toBeNull()
  })

  it('labels what is pending so the UI can show it', () => {
    const first = step(press('k'), null)

    expect(first.resolution.type === 'pending' && first.resolution.label).toBeTruthy()
  })

  it('leaves single-chord bindings firing immediately', () => {
    expect(step(press('s'), null).resolution).toEqual({ type: 'matched', id: 'save' })
  })

  it('publishes the pending label to the store, and clears it', () => {
    resolveShortcut(press('k'), shortcuts)
    expect(useKeyboardShortcutsStore.getState().pendingChordLabel).toBeTruthy()

    resolveShortcut(press('\\'), shortcuts)
    expect(useKeyboardShortcutsStore.getState().pendingChordLabel).toBeNull()
  })

  it('claims every key while a chord is open, so none reaches the shell', () => {
    // Before: only real shortcuts are claimed
    expect(peekShortcut(press('z'), shortcuts)).toBe(false)

    resolveShortcut(press('k'), shortcuts)

    // During: even an unrelated key belongs to the app, or it leaks to the PTY
    expect(peekShortcut(press('z'), shortcuts)).toBe(true)
  })

  it('peeking does not advance the chord', () => {
    resolveShortcut(press('k'), shortcuts)

    peekShortcut(press('\\'), shortcuts)
    peekShortcut(press('\\'), shortcuts)

    // Still waiting: only resolveShortcut consumes a chord
    expect(useKeyboardShortcutsStore.getState().pendingChordLabel).toBeTruthy()
    expect(resolveShortcut(press('\\'), shortcuts)).toEqual({
      type: 'matched',
      id: 'splitRight'
    })
  })

  it('formats a chord sequence as separate combos', () => {
    const formatted = formatKeyForDisplay('ctrl+k ctrl+\\')

    expect(formatted).toContain(' ')
    expect(formatted.split(' ')).toHaveLength(2)
  })
})

describe('chord conflicts', () => {
  const shortcuts = {
    palette: { id: 'palette', label: 'Palette', description: '', defaultKey: 'ctrl+k' },
    split: {
      id: 'split',
      label: 'Split',
      description: '',
      defaultKey: 'ctrl+shift+k ctrl+\\'
    }
  }

  it('reports a binding that a shorter one would shadow', () => {
    // 'ctrl+k' fires before a second chord can be pressed, so this never runs
    const conflict = findConflictingShortcut(shortcuts, 'ctrl+k ctrl+\\', 'split')

    expect(conflict?.id).toBe('palette')
  })

  it('reports the reverse too — a shorter binding under an existing prefix', () => {
    const conflict = findConflictingShortcut(shortcuts, 'ctrl+shift+k', 'palette')

    expect(conflict?.id).toBe('split')
  })

  it('allows a chord whose prefix nothing else claims', () => {
    expect(findConflictingShortcut(shortcuts, 'ctrl+shift+y ctrl+\\', 'split')).toBeUndefined()
  })

  it('still catches an exact duplicate', () => {
    expect(findConflictingShortcut(shortcuts, 'ctrl+k', 'split')?.id).toBe('palette')
  })
})

