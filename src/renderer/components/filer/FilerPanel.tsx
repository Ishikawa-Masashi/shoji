import { useCallback, useEffect, useRef } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useEditorStore } from '@/stores/editor-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { useFilerActions, useFilerInstance } from '@/stores/filer-store'
import { FilerPane } from './FilerPane'
import type { FilerSortKey } from '@/stores/filer-store'
import type { DirectoryEntry } from '@shared/types/filesystem.types'

interface FilerPanelProps {
  filerId: string
  isVisible: boolean
  /** 'horizontal' puts the panes side by side, 'vertical' stacks them (for narrow sidebars) */
  orientation?: 'horizontal' | 'vertical'
  /** 'single' shows only the active pane; Tab still flips between the two panes */
  paneMode?: 'single' | 'dual'
}

const PAGE_SIZE = 20

const SORT_CYCLE: FilerSortKey[] = ['name', 'size', 'modifiedAt']

export function FilerPanel({
  filerId,
  isVisible,
  orientation = 'horizontal',
  paneMode = 'dual'
}: FilerPanelProps): React.JSX.Element {
  const filer = useFilerInstance(filerId)
  const {
    toggleActiveSide,
    navigateTo,
    navigateUp,
    refreshPane,
    setCursor,
    moveCursor,
    toggleMarkAtCursor,
    clearMarks,
    setSort,
    syncOtherPane
  } = useFilerActions()
  const containerRef = useRef<HTMLDivElement>(null)

  // Focus the panel when it becomes the visible tab so keys work immediately
  useEffect(() => {
    if (isVisible) {
      containerRef.current?.focus()
    }
  }, [isVisible])

  const openEntry = useCallback(
    (entry: DirectoryEntry): void => {
      if (!filer) return
      if (entry.type === 'directory') {
        void navigateTo(filerId, filer.activeSide, entry.path)
        return
      }
      void (async () => {
        await useEditorStore.getState().openFile(entry.path)
        useWorkspaceStore.getState().addEditorTab(entry.path)
      })()
    },
    [filer, filerId, navigateTo]
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>): void => {
      if (!filer) return
      if (e.ctrlKey || e.metaKey || e.altKey) return

      const side = filer.activeSide
      const pane = filer[side]
      let handled = true

      switch (e.key) {
        case 'ArrowUp':
          moveCursor(filerId, side, -1)
          break
        case 'ArrowDown':
          moveCursor(filerId, side, 1)
          break
        case 'PageUp':
          moveCursor(filerId, side, -PAGE_SIZE)
          break
        case 'PageDown':
          moveCursor(filerId, side, PAGE_SIZE)
          break
        case 'Home':
          setCursor(filerId, side, 0)
          break
        case 'End':
          setCursor(filerId, side, pane.entries.length - 1)
          break
        case 'Tab':
          toggleActiveSide(filerId)
          break
        case 'Enter': {
          const entry = pane.entries[pane.cursorIndex]
          if (entry) openEntry(entry)
          break
        }
        case 'Backspace':
          void navigateUp(filerId, side)
          break
        case ' ':
          toggleMarkAtCursor(filerId, side)
          break
        case 'Escape':
          clearMarks(filerId, side)
          break
        case 'o':
          void syncOtherPane(filerId)
          break
        case 'r':
          void refreshPane(filerId, side)
          break
        case 's': {
          const nextKey =
            SORT_CYCLE[(SORT_CYCLE.indexOf(pane.sortKey) + 1) % SORT_CYCLE.length]
          setSort(filerId, side, nextKey)
          break
        }
        default:
          handled = false
      }

      if (handled) {
        e.preventDefault()
        e.stopPropagation()
      }
    },
    [
      filer,
      filerId,
      moveCursor,
      setCursor,
      toggleActiveSide,
      openEntry,
      navigateUp,
      toggleMarkAtCursor,
      clearMarks,
      syncOtherPane,
      refreshPane,
      setSort
    ]
  )

  if (!filer) {
    return (
      <div className="w-full h-full flex items-center justify-center text-muted-foreground text-sm">
        <Loader2 size={14} className="animate-spin mr-2" />
        Loading filer...
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="w-full h-full flex flex-col bg-background outline-none"
      data-testid="filer-panel"
    >
      <div
        className={cn(
          'flex-1 min-h-0 flex gap-1 p-1',
          orientation === 'vertical' && 'flex-col'
        )}
      >
        {paneMode === 'single' ? (
          // Single-pane mode shows only the active side; Tab flips to the other one
          <div className="flex-1 min-w-0 min-h-0">
            <FilerPane
              filerId={filerId}
              side={filer.activeSide}
              pane={filer[filer.activeSide]}
              isActiveSide
              onOpenEntry={openEntry}
            />
          </div>
        ) : (
          <>
            <div className="flex-1 min-w-0 min-h-0">
              <FilerPane
                filerId={filerId}
                side="left"
                pane={filer.left}
                isActiveSide={filer.activeSide === 'left'}
                onOpenEntry={openEntry}
              />
            </div>
            <div className="flex-1 min-w-0 min-h-0">
              <FilerPane
                filerId={filerId}
                side="right"
                pane={filer.right}
                isActiveSide={filer.activeSide === 'right'}
                onOpenEntry={openEntry}
              />
            </div>
          </>
        )}
      </div>

      {/* Key hint bar */}
      <div className="h-6 shrink-0 border-t border-border bg-card flex items-center gap-3 px-2 text-[10px] text-muted-foreground overflow-x-auto scrollbar-hide whitespace-nowrap">
        <span>
          <kbd className="text-foreground">Tab</kbd> Switch pane
        </span>
        <span>
          <kbd className="text-foreground">Enter</kbd> Open
        </span>
        <span>
          <kbd className="text-foreground">Bksp</kbd> Parent
        </span>
        <span>
          <kbd className="text-foreground">Space</kbd> Mark
        </span>
        <span>
          <kbd className="text-foreground">O</kbd> Sync pane
        </span>
        <span>
          <kbd className="text-foreground">S</kbd> Sort
        </span>
        <span>
          <kbd className="text-foreground">R</kbd> Refresh
        </span>
      </div>
    </div>
  )
}
