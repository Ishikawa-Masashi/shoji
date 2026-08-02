import { useRef, useEffect, useCallback, useState } from 'react'
import { BASE_EDITOR_OPTIONS, monaco, setupMonaco } from '@/lib/monaco-setup'
import { currentMonacoTheme } from '@/hooks/use-monaco-theme'
import { toMonacoLanguage } from '@/lib/monaco-languages'
import type { editor } from 'monaco-editor'

export interface VisibleLineRange {
  startLine: number
  endLine: number
}

interface UseMonacoOptions {
  content: string
  language: string
  readOnly?: boolean
  onChange: (content: string) => void
  onCursorChange: (line: number, col: number) => void
  onScrollChange: (scrollTop: number) => void
  onVisibleRangeChange?: (range: VisibleLineRange) => void
}

interface UseMonacoResult {
  /** The editor once it is mounted, or null before that. */
  editor: editor.IStandaloneCodeEditor | null
  setContent: (content: string) => void
  scrollToLine: (lineNumber: number, highlightTerm?: string) => void
  restoreViewState: (lineNumber: number, column: number, scrollTop: number) => void
}

/** Debounce for change/scroll callbacks, matching the persistence cadence. */
const CHANGE_DEBOUNCE_MS = 300
const SCROLL_DEBOUNCE_MS = 300
const VISIBLE_RANGE_DEBOUNCE_MS = 100

function getVisibleLineRangeFor(
  instance: editor.IStandaloneCodeEditor
): VisibleLineRange | null {
  const ranges = instance.getVisibleRanges()
  if (ranges.length === 0) return null

  return {
    startLine: ranges[0].startLineNumber,
    endLine: ranges[ranges.length - 1].endLineNumber
  }
}

/**
 * Mount a Monaco editor into `containerRef`.
 *
 * The editor is created once and kept across content and language changes —
 * Monaco updates both on the existing model — so typing never loses undo
 * history or the viewport.
 */
export function useMonaco(
  containerRef: React.RefObject<HTMLDivElement | null>,
  options: UseMonacoOptions
): UseMonacoResult {
  const editorRef = useRef<editor.IStandaloneCodeEditor | null>(null)
  // Mirrored into state so consumers re-render once the editor exists; the ref
  // is what callbacks read, to avoid stale closures.
  const [mountedEditor, setMountedEditor] = useState<editor.IStandaloneCodeEditor | null>(null)
  const onChangeRef = useRef(options.onChange)
  const onCursorChangeRef = useRef(options.onCursorChange)
  const onScrollChangeRef = useRef(options.onScrollChange)
  const onVisibleRangeChangeRef = useRef(options.onVisibleRangeChange)
  const contentRef = useRef(options.content)
  const isExternalUpdate = useRef(false)
  const changeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const visibleRangeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRestoreTokenRef = useRef<symbol | null>(null)

  onChangeRef.current = options.onChange
  onCursorChangeRef.current = options.onCursorChange
  onScrollChangeRef.current = options.onScrollChange
  onVisibleRangeChangeRef.current = options.onVisibleRangeChange
  contentRef.current = options.content
  // Read at creation time only; the effects below apply later changes in place
  const languageRef = useRef(options.language)
  languageRef.current = options.language
  const readOnlyRef = useRef(options.readOnly)
  readOnlyRef.current = options.readOnly

  // Create the editor once per container
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    setupMonaco()

    const instance = monaco.editor.create(container, {
      ...BASE_EDITOR_OPTIONS,
      value: contentRef.current,
      language: toMonacoLanguage(languageRef.current),
      theme: currentMonacoTheme(),
      readOnly: readOnlyRef.current ?? false,
      wordWrap: 'on',
      renderLineHighlight: 'all',
      smoothScrolling: true,
      tabSize: 2,
      // Nothing writes back to Monaco's clipboard-driven find state, so keep the
      // widget seeded from the selection like an editor is expected to
      find: { seedSearchStringFromSelection: 'selection' }
    })
    editorRef.current = instance

    const notifyVisibleRange = (): void => {
      const range = getVisibleLineRangeFor(instance)
      if (range) onVisibleRangeChangeRef.current?.(range)
    }

    const disposables = [
      instance.onDidChangeModelContent(() => {
        if (isExternalUpdate.current) return
        if (changeTimerRef.current) clearTimeout(changeTimerRef.current)
        changeTimerRef.current = setTimeout(() => {
          onChangeRef.current(instance.getValue())
        }, CHANGE_DEBOUNCE_MS)
      }),

      instance.onDidChangeCursorPosition((event) => {
        onCursorChangeRef.current(event.position.lineNumber, event.position.column)
      }),

      instance.onDidScrollChange(() => {
        if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
        scrollTimerRef.current = setTimeout(() => {
          onScrollChangeRef.current(instance.getScrollTop())
        }, SCROLL_DEBOUNCE_MS)

        if (visibleRangeTimerRef.current) clearTimeout(visibleRangeTimerRef.current)
        visibleRangeTimerRef.current = setTimeout(notifyVisibleRange, VISIBLE_RANGE_DEBOUNCE_MS)
      })
    ]

    notifyVisibleRange()
    setMountedEditor(instance)

    return () => {
      if (changeTimerRef.current) {
        clearTimeout(changeTimerRef.current)
        changeTimerRef.current = null
        // Flush the pending edit so the last keystrokes are not lost
        onChangeRef.current(instance.getValue())
      }
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current)
      if (visibleRangeTimerRef.current) clearTimeout(visibleRangeTimerRef.current)
      pendingRestoreTokenRef.current = null

      for (const disposable of disposables) disposable.dispose()
      instance.getModel()?.dispose()
      instance.dispose()
      editorRef.current = null
      setMountedEditor(null)
    }
  }, [containerRef])

  // Language and read-only are model/option updates, not a reason to rebuild
  useEffect(() => {
    const model = editorRef.current?.getModel()
    if (model) monaco.editor.setModelLanguage(model, toMonacoLanguage(options.language))
  }, [options.language])

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: options.readOnly ?? false })
  }, [options.readOnly])

  const setContent = useCallback((content: string) => {
    const instance = editorRef.current
    if (!instance || instance.getValue() === content) return

    isExternalUpdate.current = true
    // pushEditOperations keeps undo history, unlike setValue
    const model = instance.getModel()
    if (model) {
      model.pushEditOperations(
        [],
        [{ range: model.getFullModelRange(), text: content }],
        () => null
      )
    }
    isExternalUpdate.current = false
  }, [])

  const scrollToLine = useCallback((lineNumber: number, highlightTerm?: string) => {
    const instance = editorRef.current
    const model = instance?.getModel()
    if (!instance || !model) return

    const safeLine = Math.min(Math.max(1, lineNumber), model.getLineCount())
    const lineText = model.getLineContent(safeLine)
    const normalized = highlightTerm?.trim().toLowerCase()
    const matchIndex = normalized ? lineText.toLowerCase().indexOf(normalized) : -1

    if (matchIndex >= 0 && normalized) {
      instance.setSelection({
        startLineNumber: safeLine,
        startColumn: matchIndex + 1,
        endLineNumber: safeLine,
        endColumn: matchIndex + 1 + normalized.length
      })
    } else {
      instance.setPosition({ lineNumber: safeLine, column: 1 })
    }

    instance.revealLineInCenter(safeLine)

    // Report the settled position after Monaco has laid out, which matters when
    // a hidden tab becomes visible
    requestAnimationFrame(() => {
      const current = editorRef.current
      if (!current) return
      onScrollChangeRef.current(current.getScrollTop())
      const range = getVisibleLineRangeFor(current)
      if (range) onVisibleRangeChangeRef.current?.(range)
      current.focus()
    })
  }, [])

  // Restoring position deliberately does not focus: whether this editor may take
  // focus is a tab-level decision (a previewed file must leave focus in the
  // sidebar), and CodeEditor's own effect owns it.
  const restoreViewState = useCallback(
    (lineNumber: number, column: number, scrollTop: number) => {
      const instance = editorRef.current
      const model = instance?.getModel()
      if (!instance || !model) return
      if (!Number.isFinite(lineNumber) || !Number.isFinite(column)) return

      const safeLine = Math.min(Math.max(1, Math.trunc(lineNumber)), model.getLineCount())
      const safeColumn = Math.max(1, Math.trunc(column))
      const restoreToken = Symbol('restore-view-state')
      pendingRestoreTokenRef.current = restoreToken

      instance.setPosition({ lineNumber: safeLine, column: safeColumn })

      requestAnimationFrame(() => {
        const current = editorRef.current
        if (!current || pendingRestoreTokenRef.current !== restoreToken) return
        const nextScrollTop = Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0
        current.setScrollTop(nextScrollTop)
        onScrollChangeRef.current(nextScrollTop)
        const range = getVisibleLineRangeFor(current)
        if (range) onVisibleRangeChangeRef.current?.(range)
        pendingRestoreTokenRef.current = null
      })
    },
    []
  )

  return {
    editor: mountedEditor,
    setContent,
    scrollToLine,
    restoreViewState
  }
}
