import { useEffect, useRef } from 'react'
import { BASE_EDITOR_OPTIONS, monaco, setupMonaco } from '@/lib/monaco-setup'
import { currentMonacoTheme } from '@/hooks/use-monaco-theme'
import { toMonacoLanguage } from '@/lib/monaco-languages'
import type { editor } from 'monaco-editor'

export type DiffLayout = 'split' | 'unified'

export interface MonacoDiffOptions {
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
 * Mount a read-only Monaco diff editor into `container`.
 *
 * Monaco renders both layouts from one editor — `renderSideBySide` toggles
 * between the two panes and the inline view — so switching layout only updates
 * an option rather than rebuilding anything.
 */
export function useMonacoDiff(
  container: React.RefObject<HTMLDivElement | null>,
  { original, modified, language, layout, enabled }: MonacoDiffOptions
): void {
  const diffRef = useRef<editor.IStandaloneDiffEditor | null>(null)
  // Read at creation time so the initial layout does not become a rebuild trigger
  const layoutRef = useRef(layout)
  layoutRef.current = layout

  // Create the diff editor once per container
  useEffect(() => {
    const parent = container.current
    if (!parent || !enabled) return

    setupMonaco()

    const instance = monaco.editor.createDiffEditor(parent, {
      ...BASE_EDITOR_OPTIONS,
      theme: currentMonacoTheme(),
      readOnly: true,
      // Reverting a chunk would write to the working tree behind git's back
      originalEditable: false,
      renderSideBySide: layoutRef.current === 'split',
      // Long runs of identical lines are noise in a review
      hideUnchangedRegions: { enabled: true, contextLineCount: 3, minimumLineCount: 6 }
    })
    diffRef.current = instance

    return () => {
      diffRef.current = null
      instance.dispose()
    }
  }, [container, enabled])

  // Feed the two sides; new models rather than edits, since a diff is read-only
  useEffect(() => {
    const instance = diffRef.current
    if (!instance) return

    const models = {
      original: monaco.editor.createModel(original, toMonacoLanguage(language)),
      modified: monaco.editor.createModel(modified, toMonacoLanguage(language))
    }
    instance.setModel(models)

    return () => {
      // Detach before disposing so Monaco is not left holding freed models
      diffRef.current?.setModel(null)
      models.original.dispose()
      models.modified.dispose()
    }
  }, [original, modified, language, enabled])

  // Layout is a plain option, so switching does not rebuild the editor
  useEffect(() => {
    diffRef.current?.updateOptions({ renderSideBySide: layout === 'split' })
  }, [layout])
}
