import { useEffect, useMemo, useRef, useState } from 'react'
import { TableOfContents } from './TableOfContents'
import { useTocHeadings, filterTocHeadings, type TocHeading } from '@/hooks/use-toc-headings'
import { useBlockNoteActiveHeading, useLineActiveHeading } from '@/hooks/use-active-heading'
import { useTocSettingsStore } from '@/stores/toc-settings-store'
import type { VisibleLineRange } from '@/hooks/use-monaco'

interface BlockNoteTocApi {
  getHeadings: () => TocHeading[]
  scrollToBlock: (blockId: string) => void
}

interface LineTocApi {
  content: string
  scrollToLine: (lineNumber: number) => void
  visibleRange?: VisibleLineRange
}

/**
 * Which shape the content has, not which library renders it: block-structured
 * documents navigate by block id, flat text navigates by line number.
 */
type TocPanelProps =
  | {
      contentMode: 'blocks'
      blocks: BlockNoteTocApi
      container: HTMLElement | null
    }
  | {
      contentMode: 'lines'
      lines: LineTocApi
    }

export function TocPanel(props: TocPanelProps): React.JSX.Element {
  const maxHeadingLevel = useTocSettingsStore((state) => state.settings.maxHeadingLevel)
  const setMaxHeadingLevel = useTocSettingsStore((state) => state.setMaxHeadingLevel)
  const [selectedHeadingId, setSelectedHeadingId] = useState<string | undefined>()

  const blockNoteHeadings = useMemo(() => {
    if (props.contentMode !== 'blocks') {
      return []
    }

    return filterTocHeadings(props.blocks.getHeadings(), maxHeadingLevel)
  }, [maxHeadingLevel, props])

  const lineHeadingsResult = useTocHeadings({
    content: props.contentMode === 'lines' ? props.lines.content : '',
    maxLevel: maxHeadingLevel
  })

  const headings =
    props.contentMode === 'blocks' ? blockNoteHeadings : lineHeadingsResult.headings

  const blockNoteActiveHeadingId = useBlockNoteActiveHeading({
    headings: props.contentMode === 'blocks' ? blockNoteHeadings : [],
    container: props.contentMode === 'blocks' ? props.container : null,
    isEnabled: props.contentMode === 'blocks'
  })

  const lineActiveHeadingId = useLineActiveHeading({
    headings: props.contentMode === 'lines' ? lineHeadingsResult.headings : [],
    visibleRange: props.contentMode === 'lines' ? props.lines.visibleRange : undefined
  })

  const scrollActiveHeadingId =
    props.contentMode === 'blocks' ? blockNoteActiveHeadingId : lineActiveHeadingId

  const prevScrollRef = useRef(scrollActiveHeadingId)

  // When the scroll-based active heading changes after a click, clear the optimistic selection
  useEffect(() => {
    if (!selectedHeadingId) {
      prevScrollRef.current = scrollActiveHeadingId
      return
    }

    if (scrollActiveHeadingId !== prevScrollRef.current) {
      prevScrollRef.current = scrollActiveHeadingId
      setSelectedHeadingId(undefined)
    }
  }, [scrollActiveHeadingId, selectedHeadingId])

  const activeHeadingId = selectedHeadingId ?? scrollActiveHeadingId

  const handleHeadingClick = (heading: TocHeading): void => {
    if (props.contentMode === 'blocks') {
      if (heading.blockId) {
        setSelectedHeadingId(heading.id)
        props.blocks.scrollToBlock(heading.blockId)
      }
      return
    }

    if (heading.line) {
      setSelectedHeadingId(heading.id)
      props.lines.scrollToLine(heading.line)
    }
  }

  return (
    <TableOfContents
      headings={headings}
      activeHeadingId={activeHeadingId}
      maxHeadingLevel={maxHeadingLevel}
      onHeadingClick={handleHeadingClick}
      onMaxHeadingLevelChange={setMaxHeadingLevel}
    />
  )
}
