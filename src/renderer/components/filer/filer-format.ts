/**
 * Formatting helpers for the dual-pane filer.
 */

import { cn } from '@/lib/utils'

/**
 * Selection/mark styling shared by every filer row, in both the list/tree rows
 * and the narrower column-view rows. Kept in one place so the two never drift
 * apart visually — a mismatch here is invisible to tests.
 */
export function filerRowStateClasses(state: {
  isSelected: boolean
  /** Selection in the focused pane is highlighted more strongly */
  isStrongSelection: boolean
  isMarked: boolean
}): string {
  return cn(
    state.isSelected && state.isStrongSelection && 'bg-accent text-accent-foreground',
    state.isSelected && !state.isStrongSelection && 'bg-secondary/70',
    !state.isSelected && 'hover:bg-secondary/40',
    state.isMarked && 'text-amber-500'
  )
}

export function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = size / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex++
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unitIndex]}`
}

export function formatModifiedAt(timestamp: number): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
