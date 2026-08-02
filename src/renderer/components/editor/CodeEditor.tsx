import { useRef, useEffect, useMemo, useState, useCallback } from 'react'
import { useShallow } from 'zustand/shallow'
import type { GroupImperativeHandle, OnPanelResize } from 'react-resizable-panels'
import { useMonaco, type VisibleLineRange } from '@/hooks/use-monaco'
import { TocPanel } from './TocPanel'
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable'
import { useTocSettingsStore } from '@/stores/toc-settings-store'
import { TOC_MAX_WIDTH, TOC_MIN_WIDTH } from '@/types/settings'

interface CodeEditorProps {
  filePath: string
  content: string
  language: string
  readOnly?: boolean
  isVisible: boolean
  /** Take focus when shown. False for preview tabs, which keep focus in the sidebar. */
  autoFocus?: boolean
  initialCursorPosition?: { line: number; col: number }
  initialScrollTop?: number
  onChange: (content: string) => void
  onCursorChange: (line: number, col: number) => void
  onScrollChange: (scrollTop: number) => void
}

function getTocPercentBounds(panelWidth: number): { minPercent: number; maxPercent: number } {
  const minPercent = (TOC_MIN_WIDTH / panelWidth) * 100
  const maxPercent = (TOC_MAX_WIDTH / panelWidth) * 100

  return {
    minPercent,
    maxPercent: Math.max(minPercent, maxPercent)
  }
}

export function CodeEditor({
  filePath,
  content,
  language,
  readOnly = false,
  isVisible,
  autoFocus = true,
  initialCursorPosition,
  initialScrollTop = 0,
  onChange,
  onCursorChange,
  onScrollChange
}: CodeEditorProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const lastAppliedLineRef = useRef<number | null>(null)
  const pendingRevealLineRef = useRef<number | null>(null)
  const pendingRevealTermRef = useRef<string | undefined>(undefined)
  const hasRestoredViewStateRef = useRef(false)
  const layoutRef = useRef<HTMLDivElement>(null)
  const panelGroupRef = useRef<GroupImperativeHandle>(null)
  const [visibleRange, setVisibleRange] = useState<VisibleLineRange | undefined>()
  const [layoutWidth, setLayoutWidth] = useState(0)
  const { isTocHydrated, isTocVisible, tocWidth, setTocWidth } = useTocSettingsStore(
    useShallow((state) => ({
      isTocHydrated: state.isLoaded || state.loadFailed,
      isTocVisible: state.settings.isVisible,
      tocWidth: state.settings.width,
      setTocWidth: state.setWidth
    }))
  )

  const { editor, setContent, scrollToLine, restoreViewState } = useMonaco(containerRef, {
    content,
    language,
    readOnly,
    onChange,
    onCursorChange,
    onScrollChange,
    onVisibleRangeChange: setVisibleRange
  })

  const getPanelWidth = useCallback((): number => {
    return layoutWidth || layoutRef.current?.clientWidth || 1000
  }, [layoutWidth])

  const getTocPanelSizePercent = useCallback((): number => {
    const panelWidth = getPanelWidth()
    const { minPercent, maxPercent } = getTocPercentBounds(panelWidth)
    const widthRatio = panelWidth > 0 ? tocWidth / panelWidth : 0

    return Math.min(maxPercent, Math.max(minPercent, widthRatio * 100))
  }, [getPanelWidth, tocWidth])

  const tocPanelBounds = useMemo(() => getTocPercentBounds(getPanelWidth()), [getPanelWidth])
  const tocPanelDefaultSize = useMemo(() => getTocPanelSizePercent(), [getTocPanelSizePercent])
  const canRenderToc = isTocHydrated && isTocVisible && language === 'markdown'

  const handleTocResize = useCallback<NonNullable<OnPanelResize>>(
    (panelSize, _id, prevPanelSize): void => {
      const size = panelSize.asPercentage
      const prevSize = prevPanelSize?.asPercentage
      const panelWidth = getPanelWidth()
      const { minPercent, maxPercent } = getTocPercentBounds(panelWidth)
      const clampedSize = Math.min(maxPercent, Math.max(minPercent, size))
      const nextPixels = Math.round((clampedSize / 100) * panelWidth)

      if (prevSize !== size) {
        setTocWidth(nextPixels)
      }
    },
    [getPanelWidth, setTocWidth]
  )

  // Update content when it changes from external source (file reload)
  const prevContentRef = useRef(content)
  useEffect(() => {
    if (content !== prevContentRef.current) {
      setContent(content)
      prevContentRef.current = content
    }
  }, [content, setContent])

  useEffect(() => {
    lastAppliedLineRef.current = null
    pendingRevealLineRef.current = null
    pendingRevealTermRef.current = undefined
    hasRestoredViewStateRef.current = false
  }, [filePath])

  useEffect(() => {
    const element = layoutRef.current
    if (!element) {
      return
    }

    const updateLayoutWidth = (): void => {
      setLayoutWidth(element.clientWidth)
    }

    updateLayoutWidth()

    const observer = new ResizeObserver(() => {
      updateLayoutWidth()
    })

    observer.observe(element)

    return () => observer.disconnect()
  }, [])

  // Focus when becoming visible. `autoFocus` flips to true the moment a preview
  // tab is pinned, which is what moves focus here on a double click.
  useEffect(() => {
    if (isVisible && editor && autoFocus) {
      editor.focus()
    }
  }, [isVisible, editor, autoFocus])

  useEffect(() => {
    if (hasRestoredViewStateRef.current) {
      return
    }

    const initialLine = initialCursorPosition?.line
    const initialCol = initialCursorPosition?.col ?? 1

    if (!initialLine) {
      return
    }

    // Intentionally wait until the editor is visible before restoring view state.
    // Hidden mounts don't have stable layout metrics yet; restoring too early can
    // misplace cursor/scroll. Keep `isVisible` in dependencies to retry when shown.
    if (!editor || !isVisible) {
      return
    }

    restoreViewState(initialLine, initialCol, initialScrollTop)
    hasRestoredViewStateRef.current = true
    lastAppliedLineRef.current = initialLine
  }, [initialCursorPosition, initialScrollTop, isVisible, restoreViewState, editor])

  useEffect(() => {
    const pending = (window as unknown as {
      __termulPendingRevealLine?: { filePath: string; lineNumber: number; searchTerm?: string }
    }).__termulPendingRevealLine

    if (
      pending &&
      pending.filePath === filePath &&
      isVisible &&
      editor
    ) {
      scrollToLine(pending.lineNumber, pending.searchTerm)
      lastAppliedLineRef.current = pending.lineNumber
      pendingRevealLineRef.current = null
      pendingRevealTermRef.current = undefined
      ;(window as unknown as { __termulPendingRevealLine?: unknown }).__termulPendingRevealLine = undefined
    }

    const handler = (event: Event): void => {
      const customEvent = event as CustomEvent<{
        filePath: string
        lineNumber: number
        searchTerm?: string
      }>
      if (!customEvent.detail) return
      if (customEvent.detail.filePath !== filePath) return

      if (!isVisible || !editor) {
        pendingRevealLineRef.current = customEvent.detail.lineNumber
        pendingRevealTermRef.current = customEvent.detail.searchTerm
        return
      }

      scrollToLine(customEvent.detail.lineNumber, customEvent.detail.searchTerm)
      lastAppliedLineRef.current = customEvent.detail.lineNumber
      pendingRevealLineRef.current = null
      pendingRevealTermRef.current = undefined
    }

    window.addEventListener('termul:reveal-line', handler)
    return () => window.removeEventListener('termul:reveal-line', handler)
  }, [filePath, isVisible, scrollToLine, editor])

  useEffect(() => {
    if (!isVisible || !editor || pendingRevealLineRef.current == null) {
      return
    }

    scrollToLine(pendingRevealLineRef.current, pendingRevealTermRef.current)
    lastAppliedLineRef.current = pendingRevealLineRef.current
    pendingRevealLineRef.current = null
    pendingRevealTermRef.current = undefined
  }, [isVisible, scrollToLine, editor])

  useEffect(() => {
    if (!canRenderToc) {
      return
    }

    const group = panelGroupRef.current
    if (!group) {
      return
    }

    const tocSize = getTocPanelSizePercent()
    const currentTocSize = group.getLayout()['toc']

    if (currentTocSize !== undefined && Math.abs(currentTocSize - tocSize) < 0.5) {
      return
    }

    try {
      group.setLayout({ content: 100 - tocSize, toc: tocSize })
    } catch {
      // react-resizable-panels v4 throws when a layout violates panel min/max
      // constraints or before the panels have registered. This sync is
      // best-effort — the panels keep their defaultSize when it is rejected.
    }
  }, [canRenderToc, getTocPanelSizePercent])

  return (
    <div
      className={isVisible ? 'h-full w-full' : 'absolute inset-0 invisible pointer-events-none overflow-hidden'}
    >
      <div ref={layoutRef} className="h-full w-full">
        <ResizablePanelGroup groupRef={panelGroupRef} orientation="horizontal">
          <ResizablePanel
            id="content"
            defaultSize={`${canRenderToc ? 100 - tocPanelDefaultSize : 100}%`}
            minSize="60%"
          >
            <div ref={containerRef} className="w-full h-full overflow-hidden" />
          </ResizablePanel>

          {canRenderToc && (
            <>
              <ResizableHandle />
              <ResizablePanel
                id="toc"
                defaultSize={`${tocPanelDefaultSize}%`}
                minSize={`${tocPanelBounds.minPercent}%`}
                maxSize={`${tocPanelBounds.maxPercent}%`}
                onResize={handleTocResize}
              >
                <div
                  className="h-full"
                  style={{ minWidth: TOC_MIN_WIDTH, maxWidth: TOC_MAX_WIDTH, width: '100%' }}
                >
                  <TocPanel
                    contentMode="lines"
                    lines={{
                      content,
                      scrollToLine,
                      visibleRange
                    }}
                  />
                </div>
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>
    </div>
  )
}
