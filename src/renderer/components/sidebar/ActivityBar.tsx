import { useCallback, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useFocusRegion } from '@/hooks/use-focus-region'
import { ACTIVITY_BAR_REGION_ID } from '@/lib/focus-regions'
import type { SidebarView } from '@/sidebar-views'
import type { SidebarViewId } from '@/types/settings'

interface ActivityBarProps {
  views: SidebarView[]
  /** The view the sidebar is showing, or null when it is collapsed. */
  activeViewId: SidebarViewId | null
  /** Select a view, or collapse the sidebar when it is already the active one. */
  onSelectView: (id: SidebarViewId) => void
  /** Shown in each button's tooltip so the shortcut is discoverable in place. */
  getShortcutLabel: (id: string) => string | undefined
}

/**
 * The vertical strip of tool-view icons on the far left.
 *
 * These buttons used to sit in the title bar, several centimetres away from the
 * panel they open and mixed in with window-level actions. Anchoring them to the
 * sidebar's edge makes the relationship visible and keeps the title bar for
 * app-level destinations.
 */
export function ActivityBar({
  views,
  activeViewId,
  onSelectView,
  getShortcutLabel
}: ActivityBarProps): React.JSX.Element {
  const navRef = useRef<HTMLElement | null>(null)

  // Landing on the button of the view already showing means the first arrow
  // press moves from where the user is, not from the top of the strip.
  const focusActiveButton = useCallback((): boolean => {
    const nav = navRef.current
    if (!nav) return false
    const target =
      nav.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ??
      nav.querySelector<HTMLButtonElement>('button')
    if (!target) return false
    target.focus()
    return document.activeElement === target
  }, [])

  const registerRegion = useFocusRegion(ACTIVITY_BAR_REGION_ID, focusActiveButton)

  const attachNav = useCallback(
    (element: HTMLElement | null): void => {
      navRef.current = element
      registerRegion(element)
    },
    [registerRegion]
  )

  // Roving tabindex: the strip is one tab stop, and the arrows move within it.
  // Without this, Tab would walk through every tool view before reaching the
  // content, which is the thing the strip exists to get you to.
  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLElement>): void => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return

    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'))
    if (buttons.length === 0) return

    e.preventDefault()
    const delta = e.key === 'ArrowDown' ? 1 : -1
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const nextIndex =
      currentIndex === -1 ? 0 : (currentIndex + delta + buttons.length) % buttons.length
    buttons[nextIndex].focus()
  }, [])

  return (
    // `relative` on every focus region anchors the outline index.css draws for
    // the region that holds the keyboard.
    <nav
      ref={attachNav}
      onKeyDown={handleKeyDown}
      className="relative flex flex-col items-center w-11 shrink-0 py-1 gap-0.5"
      aria-label="Sidebar views"
      data-testid="activity-bar"
    >
      {views.map((view, index) => {
        const Icon = view.icon
        const isActive = activeViewId === view.id
        const isTabStop = activeViewId === null ? index === 0 : isActive
        const shortcut = getShortcutLabel(view.shortcutId)

        return (
          <button
            key={view.id}
            type="button"
            onClick={() => onSelectView(view.id)}
            className={cn(
              'relative h-10 w-10 inline-flex items-center justify-center rounded-lg transition-colors',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
              isActive
                ? 'text-foreground bg-secondary'
                : 'text-muted-foreground hover:text-foreground hover:bg-secondary/50'
            )}
            title={shortcut ? `${view.title} (${shortcut})` : view.title}
            aria-label={
              isActive ? `Hide ${view.title}` : `Show ${view.title}`
            }
            aria-pressed={isActive}
            tabIndex={isTabStop ? 0 : -1}
            data-testid={`activity-bar-${view.id}`}
          >
            {/* Active marker, matching the tab bar's selected-item language */}
            {isActive && (
              <span className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-full bg-primary" />
            )}
            <Icon size={18} />
          </button>
        )
      })}
    </nav>
  )
}
