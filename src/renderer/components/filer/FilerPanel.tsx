import { useCallback, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useEditorStore } from '@/stores/editor-store'
import { useWorkspaceStore } from '@/stores/workspace-store'
import {
  findParentRowIndex,
  getVisibleRowCount,
  getVisibleRows,
  useFilerActions,
  useFilerInstance,
  useFilerStore
} from '@/stores/filer-store'
import { FilerPane } from './FilerPane'
import type { FilerSortKey, FilerVisibleRow } from '@/stores/filer-store'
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
  const { t } = useTranslation('filer')
  const filer = useFilerInstance(filerId)
  const {
    toggleActiveSide,
    navigateTo,
    navigateUp,
    goBack,
    goForward,
    refreshPane,
    setCursor,
    moveCursor,
    toggleMarkAtCursor,
    clearMarks,
    setSort,
    syncOtherPane,
    toggleViewMode,
    toggleTreeDir
  } = useFilerActions()
  const containerRef = useRef<HTMLDivElement>(null)

  // Focus the panel when it becomes the visible tab so keys work immediately
  useEffect(() => {
    if (isVisible) {
      containerRef.current?.focus()
    }
  }, [isVisible])

  // Read the filer via getState so this callback stays referentially stable —
  // it is passed to the memoized FilerPane below.
  /**
   * Open an entry in the editor area. A single click previews the file — the
   * next previewed file replaces that tab — while opening it outright pins it.
   * Directories navigate instead, and never preview.
   */
  const openEntry = useCallback(
    (entry: DirectoryEntry, preview = false): void => {
      const current = useFilerStore.getState().filers.get(filerId)
      if (!current) return
      if (entry.type === 'directory') {
        if (preview) return
        void navigateTo(filerId, current.activeSide, entry.path)
        return
      }
      void (async () => {
        await useEditorStore.getState().openFile(entry.path)
        useWorkspaceStore.getState().addEditorTab(entry.path, { preview })
      })()
    },
    [filerId, navigateTo]
  )

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>): void => {
      if (!filer) return

      // Alt+Arrow walks the history, matching browsers and file managers
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowLeft') {
          void goBack(filerId, filer.activeSide)
        } else if (e.key === 'ArrowRight') {
          void goForward(filerId, filer.activeSide)
        } else {
          return
        }
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return

      const side = filer.activeSide
      const pane = filer[side]
      // Built on demand and reused — most keys (plain cursor movement above
      // all) never need the flattened rows, and this runs on every keystroke
      let cachedRows: FilerVisibleRow[] | null = null
      const rows = (): FilerVisibleRow[] => {
        if (cachedRows === null) cachedRows = getVisibleRows(pane)
        return cachedRows
      }
      const cursorRow = (): FilerVisibleRow | undefined => rows()[pane.cursorIndex]
      let handled = true

      switch (e.key) {
        case 'ArrowUp':
          moveCursor(filerId, side, -1)
          break
        case 'ArrowDown':
          moveCursor(filerId, side, 1)
          break
        case 'ArrowRight':
          // Column view: descend into the previewed directory
          if (pane.viewMode === 'column') {
            const row = cursorRow()
            if (row?.entry.type === 'directory') {
              void navigateTo(filerId, side, row.entry.path)
            } else {
              handled = false
            }
            break
          }
          // Tree view: expand the directory under the cursor
          {
            const row = cursorRow()
            if (
              pane.viewMode === 'tree' &&
              row?.entry.type === 'directory' &&
              !pane.expandedDirs.has(row.entry.path)
            ) {
              void toggleTreeDir(filerId, side, row.entry.path)
            } else {
              handled = false
            }
          }
          break
        case 'ArrowLeft':
          // Column view: ascend into the parent column
          if (pane.viewMode === 'column') {
            void navigateUp(filerId, side)
            break
          }
          // Tree view: collapse the expanded directory, or jump to the parent row
          {
            const row = cursorRow()
            if (pane.viewMode !== 'tree' || !row) {
              handled = false
              break
            }
            if (row.entry.type === 'directory' && pane.expandedDirs.has(row.entry.path)) {
              void toggleTreeDir(filerId, side, row.entry.path)
              break
            }
            const parentIndex = findParentRowIndex(rows(), pane.cursorIndex)
            if (parentIndex >= 0) {
              setCursor(filerId, side, parentIndex)
            } else {
              handled = false
            }
          }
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
          setCursor(filerId, side, getVisibleRowCount(pane) - 1)
          break
        case 'Tab':
          toggleActiveSide(filerId)
          break
        case 'Enter': {
          const row = cursorRow()
          if (!row) break
          // Tree view expands directories in place instead of navigating
          if (pane.viewMode === 'tree' && row.entry.type === 'directory') {
            void toggleTreeDir(filerId, side, row.entry.path)
          } else {
            openEntry(row.entry)
          }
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
        case 't':
          toggleViewMode(filerId, side)
          break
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
      navigateTo,
      setCursor,
      toggleActiveSide,
      openEntry,
      navigateUp,
      goBack,
      goForward,
      toggleMarkAtCursor,
      clearMarks,
      syncOtherPane,
      refreshPane,
      setSort,
      toggleViewMode,
      toggleTreeDir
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
        {/* Single-pane mode shows only the active side; Tab flips to the other one */}
        {(paneMode === 'single' ? [filer.activeSide] : (['left', 'right'] as const)).map(
          (side) => (
            <div key={side} className="flex-1 min-w-0 min-h-0">
              <FilerPane
                filerId={filerId}
                side={side}
                pane={filer[side]}
                isActiveSide={filer.activeSide === side}
                onOpenEntry={openEntry}
              />
            </div>
          )
        )}
      </div>

      {/* Key hint bar */}
      <div className="h-6 shrink-0 border-t border-border bg-card flex items-center gap-3 px-2 text-[10px] text-muted-foreground overflow-x-auto scrollbar-hide whitespace-nowrap">
        <span>
          <kbd className="text-foreground">Tab</kbd> {t('hints.switchPane')}
        </span>
        <span>
          <kbd className="text-foreground">Enter</kbd> {t('hints.open')}
        </span>
        <span>
          <kbd className="text-foreground">Bksp</kbd> {t('hints.parent')}
        </span>
        <span>
          <kbd className="text-foreground">Alt+←/→</kbd> {t('hints.history')}
        </span>
        <span>
          <kbd className="text-foreground">Space</kbd> {t('hints.mark')}
        </span>
        <span>
          <kbd className="text-foreground">O</kbd> {t('hints.syncPane')}
        </span>
        <span>
          <kbd className="text-foreground">S</kbd> {t('hints.sort')}
        </span>
        <span>
          <kbd className="text-foreground">T</kbd> {t('hints.view')}
        </span>
        <span>
          <kbd className="text-foreground">R</kbd> {t('hints.refresh')}
        </span>
      </div>
    </div>
  )
}
