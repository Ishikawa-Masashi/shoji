import { cn } from '@/lib/utils'
import { ConnectedTerminal } from './ConnectedTerminal'
import { useTerminalActions } from '@/stores/terminal-store'
import type { Terminal } from '@/types/folder'

interface KeepAliveConnectedTerminalProps {
  terminal: Terminal
  /** When false the terminal stays mounted (and its PTY attached) but hidden. */
  isVisible: boolean
}

/**
 * A store-bound terminal that remains mounted while hidden, so switching tabs or
 * panes never tears down the PTY or loses scrollback. Shared by the workspace
 * pane content and the terminal dock — the single place that wires a store
 * terminal to <ConnectedTerminal>.
 */
export function KeepAliveConnectedTerminal({
  terminal,
  isVisible
}: KeepAliveConnectedTerminalProps): React.JSX.Element {
  const { setTerminalPtyId } = useTerminalActions()

  return (
    <div
      className={cn('w-full h-full', !isVisible && 'absolute inset-0 invisible')}
      {...(isVisible ? { 'data-active-surface': '' } : {})}
    >
      <ConnectedTerminal
        terminalId={terminal.ptyId}
        storeTerminalId={terminal.id}
        autoSpawn={false}
        spawnOptions={{
          folderId: terminal.folderId,
          shell: terminal.shell,
          cwd: terminal.cwd
        }}
        onBoundToStoreTerminal={(ptyId) => {
          if (terminal.ptyId !== ptyId) setTerminalPtyId(terminal.id, ptyId)
        }}
        initialScrollback={terminal.pendingScrollback}
        className="w-full h-full"
        isVisible={isVisible}
      />
    </div>
  )
}
