import { useEffect, useRef } from 'react'
import { EditorState, Compartment } from '@codemirror/state'
import { EditorView, lineNumbers } from '@codemirror/view'
import { MergeView, unifiedMergeView } from '@codemirror/merge'
import { bracketMatching, foldGutter } from '@codemirror/language'
import { createTermulTheme } from '@/components/editor/codemirror-theme'
import { isDarkMode, useCodeMirrorTheme } from '@/hooks/use-codemirror-theme'
import { loadLanguageExtension } from '@/lib/codemirror-languages'
import type { Extension, StateEffect } from '@codemirror/state'

export type DiffLayout = 'split' | 'unified'

export interface MergeViewOptions {
  /** Left side — the version being compared against. */
  original: string
  /** Right side — the version with the changes. */
  modified: string
  /** Language id from `detectLanguage`, for syntax highlighting. */
  language: string
  layout: DiffLayout
  /** Skip building until the documents are ready. */
  enabled: boolean
}

/**
 * Mount a read-only CodeMirror diff into `container`.
 *
 * Both layouts come from `@codemirror/merge`: `split` is a two-editor
 * `MergeView`, `unified` is a single editor with the deletions inlined. The
 * view is rebuilt when the documents, language or layout change — diffs are
 * short-lived and read-only, so there is no state worth preserving across those.
 */
export function useMergeView(
  container: React.RefObject<HTMLDivElement | null>,
  { original, modified, language, layout, enabled }: MergeViewOptions
): void {
  const languageCompartment = useRef(new Compartment())
  const viewRef = useRef<MergeView | EditorView | null>(null)
  // A split view has two editors to keep in sync, a unified one has a single one
  const themeCompartment = useCodeMirrorTheme((effects) => {
    if (viewRef.current) dispatchToEditors(viewRef.current, effects)
  })

  useEffect(() => {
    const parent = container.current
    if (!parent || !enabled) return

    const shared: Extension[] = [
      lineNumbers(),
      bracketMatching(),
      foldGutter(),
      EditorView.editable.of(false),
      EditorView.lineWrapping,
      themeCompartment.current.of(createTermulTheme(isDarkMode())),
      // Filled in below once the language chunk resolves
      languageCompartment.current.of([])
    ]

    const view =
      layout === 'split'
        ? new MergeView({
            a: { doc: original, extensions: shared },
            b: { doc: modified, extensions: shared },
            parent,
            gutter: true,
            highlightChanges: true,
            // Long runs of identical lines are noise in a review
            collapseUnchanged: { margin: 3, minSize: 6 }
          })
        : new EditorView({
            parent,
            state: EditorState.create({
              doc: modified,
              extensions: [
                ...shared,
                unifiedMergeView({
                  original,
                  // Read-only view: accepting or reverting a chunk would write
                  // to the working tree behind git's back
                  mergeControls: false,
                  collapseUnchanged: { margin: 3, minSize: 6 }
                })
              ]
            })
          })
    viewRef.current = view

    // Syntax highlighting is an enhancement, so it is applied after the fact:
    // a slow or failed language chunk must never leave the diff unrendered.
    let cancelled = false
    void loadLanguageExtension(language).then((extension) => {
      if (cancelled || !extension) return
      dispatchToEditors(view, languageCompartment.current.reconfigure(extension))
    })

    return () => {
      cancelled = true
      view.destroy()
      viewRef.current = null
    }
  }, [container, original, modified, language, layout, enabled])
}

/** Apply an effect to both editors of a split view, or the single unified one. */
function dispatchToEditors(
  view: MergeView | EditorView,
  effects: StateEffect<unknown>
): void {
  if (view instanceof MergeView) {
    view.a.dispatch({ effects })
    view.b.dispatch({ effects })
  } else {
    view.dispatch({ effects })
  }
}
