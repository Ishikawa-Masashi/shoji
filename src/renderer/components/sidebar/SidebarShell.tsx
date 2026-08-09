import { useCallback, useRef } from 'react'
import { usePanelResize } from '@/hooks/use-panel-resize'
import { useFocusRegion } from '@/hooks/use-focus-region'
import { SIDEBAR_FOLDERS_REGION_ID, SIDEBAR_VIEW_REGION_ID } from '@/lib/focus-regions'
import { focusFirstTarget } from '@/lib/focus-navigation'
import { FoldersSection } from './FoldersSection'
import type { SidebarView, SidebarViewFolder } from '@/sidebar-views'

interface SidebarShellProps {
  view: SidebarView
  folder: SidebarViewFolder
  onNewFolder: () => void
}

/**
 * The one sidebar column. It owns the chrome every tool view used to carry its
 * own copy of — width, persistence and the drag handle — so switching views
 * only swaps the content below the folders section.
 *
 * Width is tracked per view (the dual-pane filer wanted several times the
 * explorer's), which `usePanelResize` handles by re-reading when the storage
 * key changes, so the folders list above survives a view switch untouched.
 */
export function SidebarShell({
  view,
  folder,
  onNewFolder
}: SidebarShellProps): React.JSX.Element {
  const { width, handleResizeMouseDown, handleResizeKeyDown } = usePanelResize({
    side: 'left',
    storageKey: view.width.storageKey,
    minWidth: view.width.min,
    maxWidth: view.width.max,
    defaultWidth: view.width.default
  })

  const foldersRef = useRef<HTMLDivElement | null>(null)
  const viewRef = useRef<HTMLDivElement | null>(null)

  const registerFoldersRegion = useFocusRegion(
    SIDEBAR_FOLDERS_REGION_ID,
    useCallback((): boolean => {
      const folders = foldersRef.current
      if (!folders) return false

      // The folder you are on, as the activity bar does with its tool buttons —
      // landing on the section's collapse toggle would make the first arrow
      // press go somewhere unrelated to the list.
      const target =
        folders.querySelector<HTMLButtonElement>('button[aria-current="page"]') ??
        folders.querySelector<HTMLButtonElement>('button')
      if (target) {
        target.focus()
        return document.activeElement === target
      }
      return focusFirstTarget(folders)
    }, [])
  )

  const registerViewRegion = useFocusRegion(
    SIDEBAR_VIEW_REGION_ID,
    useCallback((): boolean => {
      const view = viewRef.current
      return view ? focusFirstTarget(view) : false
    }, [])
  )

  const attachFolders = useCallback(
    (element: HTMLDivElement | null): void => {
      foldersRef.current = element
      registerFoldersRegion(element)
    },
    [registerFoldersRegion]
  )

  const attachView = useCallback(
    (element: HTMLDivElement | null): void => {
      viewRef.current = element
      registerViewRegion(element)
    },
    [registerViewRegion]
  )

  return (
    <div
      id="sidebar-panel"
      className="relative flex flex-col flex-shrink-0 h-full mr-2 min-h-0"
      style={{ width }}
      data-testid="sidebar-panel"
    >
      {/* Both region wrappers are focusable and carry their own ring: a region
          whose content offers no focus target falls back to focusing the
          container, which is a silent no-op on a plain div. `relative` anchors
          the outline index.css draws for the region holding the keyboard. */}
      <div
        ref={attachFolders}
        tabIndex={-1}
        className="relative shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
      >
        <FoldersSection onNewFolder={onNewFolder} />
      </div>

      <div
        ref={attachView}
        tabIndex={-1}
        className="relative flex-1 min-h-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
      >
        {view.render(folder)}
      </div>

      <button
        type="button"
        onMouseDown={handleResizeMouseDown}
        onKeyDown={handleResizeKeyDown}
        className="absolute right-0 top-0 h-full w-1 cursor-col-resize bg-transparent hover:bg-primary/20"
        title="Drag to resize sidebar"
        aria-label="Resize sidebar"
        role="separator"
        aria-controls="sidebar-panel"
        aria-valuenow={width}
        aria-valuemin={view.width.min}
        aria-valuemax={view.width.max}
      />
    </div>
  )
}
