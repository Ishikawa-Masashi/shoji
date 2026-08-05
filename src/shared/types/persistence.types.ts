// Persisted terminal data (subset of Terminal for storage)
export interface PersistedTerminal {
  id: string
  name: string
  shell: string
  cwd?: string
  scrollback?: string[] // Legacy text snapshot for restoration fallback
  transcript?: string // Raw PTY transcript for ANSI/styling-preserving restoration; cap at renderer MAX_TRANSCRIPT_CHARS to avoid unbounded persistence
}

// Default scrollback limit to prevent excessive storage
export const DEFAULT_SCROLLBACK_LIMIT = 10000

// Stored at terminals/{folderId}.json
export interface PersistedTerminalLayout {
  activeTerminalId: string | null
  terminals: PersistedTerminal[]
  updatedAt: string // ISO timestamp
}

// Window position and size state
export interface WindowState {
  x: number
  y: number
  width: number
  height: number
  isMaximized: boolean
}

// Persisted snapshot data (subset of Snapshot for storage)
export interface PersistedSnapshot {
  id: string
  folderId: string
  /** What `folderId` was called before folders were named folders. */
  projectId?: string
  name: string
  description?: string
  createdAt: string // ISO timestamp
  terminals: PersistedTerminal[]
  activeTerminalId: string | null
  tag?: 'stable' | 'base'
}

// Stored at snapshots/{folderId}.json
export interface PersistedSnapshotList {
  snapshots: PersistedSnapshot[]
  updatedAt: string // ISO timestamp
}

// Keys used for persistence storage
export const PersistenceKeys = {
  terminals: (folderId: string): string => `terminals/${folderId}`,
  snapshots: (folderId: string): string => `snapshots/${folderId}`,
  folders: 'folders',
  settings: 'settings',
  windowState: 'window-state'
} as const

// Persisted folder data (stored at folders.json)
export interface PersistedFolderData {
  folders: PersistedFolder[]
  activeFolderId: string
  updatedAt: string // ISO timestamp
}

/** Where the same data lived when folders were called projects. */
export const LEGACY_FOLDERS_KEY = 'projects'

/** The shape stored under that key. Read once; the next write uses the new one. */
export interface LegacyPersistedFolderData {
  projects: PersistedFolder[]
  activeProjectId: string
}

export interface PersistedEnvVariable {
  key: string
  value: string
  isSecret?: boolean
}

// Minimal folder data for persistence (matches Folder from renderer)
export interface PersistedFolder {
  id: string
  name: string
  color: string
  path?: string
  isArchived?: boolean
  gitBranch?: string
  defaultShell?: string
  envVars?: PersistedEnvVariable[]
}
