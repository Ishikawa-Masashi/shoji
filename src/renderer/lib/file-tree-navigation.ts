import type { DirectoryEntry } from '@shared/types/filesystem.types'

/**
 * A row the explorer is currently painting.
 *
 * The tree is a nested structure but keyboard movement is linear, so every
 * navigation decision is made against this flattened list rather than against
 * the nesting.
 */
export interface VisibleTreeRow {
  path: string
  type: 'file' | 'directory'
  parentPath: string
}

/**
 * Flatten the tree into the rows the user can actually see, top to bottom.
 *
 * The root itself is not included: the explorer paints the root's children at
 * depth 0 and gives the root no row of its own, so a cursor could never land
 * on it.
 */
export function collectVisibleRows(
  rootPath: string | null,
  directoryContents: Map<string, DirectoryEntry[]>,
  expandedDirs: Set<string>
): VisibleTreeRow[] {
  if (!rootPath) return []

  const rows: VisibleTreeRow[] = []

  function walk(dirPath: string): void {
    const entries = directoryContents.get(dirPath)
    if (!entries) return

    for (const entry of entries) {
      rows.push({ path: entry.path, type: entry.type, parentPath: dirPath })
      if (entry.type === 'directory' && expandedDirs.has(entry.path)) {
        walk(entry.path)
      }
    }
  }

  walk(rootPath)
  return rows
}

/** Where `j` / `k` land. Null means the press should do nothing. */
export function resolveVerticalTarget(
  rows: VisibleTreeRow[],
  currentPath: string | null,
  direction: 'down' | 'up'
): string | null {
  if (rows.length === 0) return null

  const index = currentPath === null ? -1 : rows.findIndex((row) => row.path === currentPath)

  // Nothing selected, or the selected row was deleted out from under us.
  // Entering from the end the key points away from puts the first candidate
  // under the cursor rather than past it.
  if (index === -1) {
    return direction === 'down' ? rows[0].path : rows[rows.length - 1].path
  }

  const nextIndex = direction === 'down' ? index + 1 : index - 1
  if (nextIndex < 0 || nextIndex >= rows.length) return null

  return rows[nextIndex].path
}
