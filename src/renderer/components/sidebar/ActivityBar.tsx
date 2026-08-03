import { cn } from '@/lib/utils'
import type { SidebarView, SidebarViewSettingKey } from '@/sidebar-views'

interface ActivityBarProps {
  views: SidebarView[]
  /** The view the sidebar is showing, or null when it is collapsed. */
  activeViewKey: SidebarViewSettingKey | null
  /** Select a view, or collapse the sidebar when it is already the active one. */
  onSelectView: (key: SidebarViewSettingKey) => void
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
  activeViewKey,
  onSelectView,
  getShortcutLabel
}: ActivityBarProps): React.JSX.Element {
  return (
    <nav
      className="flex flex-col items-center w-11 shrink-0 py-1 gap-0.5"
      aria-label="Sidebar views"
      data-testid="activity-bar"
    >
      {views.map((view) => {
        const Icon = view.icon
        const isActive = activeViewKey === view.settingKey
        const shortcut = getShortcutLabel(view.shortcutId)

        return (
          <button
            key={view.id}
            type="button"
            onClick={() => onSelectView(view.settingKey)}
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
