import { useCallback, useRef } from 'react'
import { Sparkles, X } from 'lucide-react'
import { AgentPanel } from '@/components/agent/AgentPanel'
import { usePanelResize } from '@/hooks/use-panel-resize'
import { useFocusRegion } from '@/hooks/use-focus-region'
import { RIGHT_SIDEBAR_REGION_ID } from '@/lib/focus-regions'
import { focusFirstTarget } from '@/lib/focus-navigation'

/**
 * The right-hand sidebar, which hosts the agent.
 *
 * The agent lives here rather than only in a pane tab because a chat is a
 * companion to the code you are reading: a tab's default is "replace the
 * editor", a sidebar's is "sit beside it". Long output is not a reason to
 * prefer a tab — diffs already open as their own tabs — but a tab is still
 * offered for when you want the room.
 */

/** One conversation belongs to the sidebar; tabs get their own generated ids. */
export const SIDEBAR_AGENT_SESSION_ID = 'sidebar-agent'

const WIDTH = {
  min: 280,
  max: 720,
  default: 360,
  storageKey: 'shoji:right-sidebar-width'
}

interface RightSidebarProps {
  onClose: () => void
}

export function RightSidebar({ onClose }: RightSidebarProps): React.JSX.Element {
  const { width, handleResizeMouseDown, handleResizeKeyDown } = usePanelResize({
    side: 'right',
    storageKey: WIDTH.storageKey,
    minWidth: WIDTH.min,
    maxWidth: WIDTH.max,
    defaultWidth: WIDTH.default
  })

  const panelRef = useRef<HTMLDivElement | null>(null)

  const registerRegion = useFocusRegion(
    RIGHT_SIDEBAR_REGION_ID,
    useCallback((): boolean => {
      const panel = panelRef.current
      return panel ? focusFirstTarget(panel) : false
    }, [])
  )

  const attachPanel = useCallback(
    (element: HTMLDivElement | null): void => {
      panelRef.current = element
      registerRegion(element)
    },
    [registerRegion]
  )

  return (
    <div
      id="right-sidebar-panel"
      ref={attachPanel}
      className="relative flex flex-col shrink-0 h-full ml-2 min-h-0 rounded-xl bg-background overflow-hidden"
      style={{ width }}
      data-testid="right-sidebar"
    >
      <div className="flex items-center gap-2 px-3 h-9 border-b border-border shrink-0">
        <Sparkles size={13} className="text-primary shrink-0" />
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Agent
        </span>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto text-muted-foreground hover:text-foreground transition-colors p-0.5"
          title="Hide agent"
          aria-label="Hide agent"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 min-h-0">
        <AgentPanel sessionId={SIDEBAR_AGENT_SESSION_ID} isVisible />
      </div>

      <button
        type="button"
        onMouseDown={handleResizeMouseDown}
        onKeyDown={handleResizeKeyDown}
        className="absolute left-0 top-0 h-full w-1 cursor-col-resize bg-transparent hover:bg-primary/20"
        title="Drag to resize the agent sidebar"
        aria-label="Resize the agent sidebar"
        role="separator"
        aria-controls="right-sidebar-panel"
        aria-valuenow={width}
        aria-valuemin={WIDTH.min}
        aria-valuemax={WIDTH.max}
      />
    </div>
  )
}
