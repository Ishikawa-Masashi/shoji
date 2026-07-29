import type { GitFileChange, GitHead } from '@shared/types/git.types'

/** Single-letter badge shown per row, matching git's short status. */
export function statusLetter(status: GitFileChange): string {
  switch (status) {
    case 'added':
      return 'A'
    case 'modified':
      return 'M'
    case 'deleted':
      return 'D'
    case 'renamed':
      return 'R'
    case 'copied':
      return 'C'
    case 'typechange':
      return 'T'
    case 'conflicted':
      return '!'
    default:
      return '?'
  }
}

export function statusColorClass(status: GitFileChange): string {
  switch (status) {
    case 'added':
      return 'text-emerald-500'
    case 'modified':
      return 'text-amber-500'
    case 'deleted':
      return 'text-destructive'
    case 'renamed':
    case 'copied':
      return 'text-sky-500'
    case 'conflicted':
      return 'text-destructive'
    default:
      return 'text-muted-foreground'
  }
}

/** '/a/b/c.ts' -> 'c.ts' */
export function fileName(path: string): string {
  return path.split('/').pop() ?? path
}

/** '/a/b/c.ts' -> '/a/b' — empty for a top-level file. */
export function directoryName(path: string): string {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

/** 'main ↑2 ↓1' — the header's one-line summary of HEAD. */
export function formatHead(head: GitHead): string {
  const parts = [head.branch]
  if (head.ahead > 0) parts.push(`↑${head.ahead}`)
  if (head.behind > 0) parts.push(`↓${head.behind}`)
  return parts.join(' ')
}

/** Short commit id, the 7 characters git itself abbreviates to. */
export function shortId(commitId: string): string {
  return commitId.slice(0, 7)
}

/** First line of a commit message — the subject. */
export function commitSubject(message: string): string {
  return message.split('\n', 1)[0] ?? ''
}

/**
 * Relative age for commit rows ("3d", "2h"), falling back to a date once a
 * commit is older than a month. `timestamp` is unix seconds as a string.
 */
export function formatCommitAge(timestamp: string, now: number = Date.now()): string {
  const seconds = Number.parseInt(timestamp, 10)
  if (!Number.isFinite(seconds)) return ''

  const elapsed = Math.max(0, Math.floor(now / 1000) - seconds)
  if (elapsed < 60) return 'now'
  if (elapsed < 3600) return `${Math.floor(elapsed / 60)}m`
  if (elapsed < 86400) return `${Math.floor(elapsed / 3600)}h`
  if (elapsed < 2592000) return `${Math.floor(elapsed / 86400)}d`

  return new Date(seconds * 1000).toLocaleDateString()
}

/**
 * Lane colors for the history graph, indexed by the backend's color number.
 * Chosen to stay legible on both themes.
 */
export const GRAPH_COLORS = [
  '#60a5fa',
  '#f59e0b',
  '#34d399',
  '#f87171',
  '#a78bfa',
  '#22d3ee',
  '#fb923c',
  '#4ade80'
] as const

export function laneColor(index: number): string {
  return GRAPH_COLORS[index % GRAPH_COLORS.length]
}
