export type TerminalContinuityEventName =
  | 'folder-switch-start'
  | 'transcript-persistence-evaluated'
  | 'restore-path-selected'
  | 'restore-replay-attempted'
  | 'restore-replay-succeeded'
  | 'restore-replay-failed'
  | 'restore-replay-skipped'
  | 'restore-complete'
  | 'restore-failed'
  | 'renderer-recovery-attempted'
  | 'renderer-recovery-succeeded'
  | 'renderer-recovery-exhausted'
  | 'renderer-recovery-failed'

export interface TerminalContinuityEvent {
  name: TerminalContinuityEventName
  timestamp: string
  correlationId?: string
  folderId?: string
  terminalId?: string
  ptyId?: string
  details?: Record<string, unknown>
}

interface TerminalContinuityDebugApi {
  getEvents: () => TerminalContinuityEvent[]
  clearEvents: () => void
}

const MAX_CONTINUITY_EVENTS = 500
const continuityEvents: TerminalContinuityEvent[] = []
const folderCorrelationIds = new Map<string, string>()

function nextCorrelationId(folderId: string): string {
  const suffix = Math.random().toString(36).slice(2, 8)
  return `continuity-${folderId}-${Date.now()}-${suffix}`
}

function getDebugApiTarget(): Record<string, unknown> | null {
  if (typeof window === 'undefined') {
    return null
  }

  return window as unknown as Record<string, unknown>
}

function updateDebugApi(): void {
  const target = getDebugApiTarget()
  if (!target) {
    return
  }

  target.__SHOJI_CONTINUITY__ = {
    getEvents: () => getTerminalContinuityEvents(),
    clearEvents: () => clearTerminalContinuityEvents()
  } satisfies TerminalContinuityDebugApi
}

export function beginFolderContinuityCorrelation(folderId: string): string {
  const correlationId = nextCorrelationId(folderId)
  folderCorrelationIds.set(folderId, correlationId)
  updateDebugApi()
  return correlationId
}

export function getFolderContinuityCorrelation(folderId?: string): string | undefined {
  if (!folderId) {
    return undefined
  }

  return folderCorrelationIds.get(folderId)
}

export function getOrCreateFolderContinuityCorrelation(folderId?: string): string | undefined {
  if (!folderId) {
    return undefined
  }

  return getFolderContinuityCorrelation(folderId) ?? beginFolderContinuityCorrelation(folderId)
}

export function recordTerminalContinuityEvent(
  event: Omit<TerminalContinuityEvent, 'timestamp'>
): TerminalContinuityEvent {
  const fullEvent: TerminalContinuityEvent = {
    ...event,
    timestamp: new Date().toISOString()
  }

  continuityEvents.push(fullEvent)
  if (continuityEvents.length > MAX_CONTINUITY_EVENTS) {
    continuityEvents.splice(0, continuityEvents.length - MAX_CONTINUITY_EVENTS)
  }

  updateDebugApi()

  if (import.meta.env.DEV) {
    console.log('[terminal-continuity]', fullEvent)
  }

  return fullEvent
}

export function getTerminalContinuityEvents(): TerminalContinuityEvent[] {
  return [...continuityEvents]
}

export function clearTerminalContinuityEvents(): void {
  continuityEvents.length = 0
  folderCorrelationIds.clear()
  updateDebugApi()
}

updateDebugApi()
