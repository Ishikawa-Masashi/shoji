import { describe, it, expect } from 'vitest'
import type { DirectoryEntry } from '@shared/types/filesystem.types'
import {
  collectVisibleRows,
  resolveHorizontalTarget,
  resolveVerticalTarget
} from './file-tree-navigation'

function entry(path: string, type: 'file' | 'directory'): DirectoryEntry {
  return {
    name: path.slice(path.lastIndexOf('/') + 1),
    path,
    type,
    extension: null,
    size: 0,
    modifiedAt: 0
  }
}

/**
 * /folder
 *   src/          (expanded)
 *     lib/        (collapsed — その中身は可視行に出ない)
 *     app.ts
 *   readme.md
 */
function sampleContents(): Map<string, DirectoryEntry[]> {
  return new Map([
    ['/folder', [entry('/folder/src', 'directory'), entry('/folder/readme.md', 'file')]],
    ['/folder/src', [entry('/folder/src/lib', 'directory'), entry('/folder/src/app.ts', 'file')]],
    ['/folder/src/lib', [entry('/folder/src/lib/deep.ts', 'file')]]
  ])
}

describe('collectVisibleRows', () => {
  it('lists rows top to bottom, descending only into expanded directories', () => {
    const rows = collectVisibleRows(
      '/folder',
      sampleContents(),
      new Set(['/folder', '/folder/src'])
    )

    expect(rows.map((row) => row.path)).toEqual([
      '/folder/src',
      '/folder/src/lib',
      '/folder/src/app.ts',
      '/folder/readme.md'
    ])
  })

  it('records the parent of each row', () => {
    const rows = collectVisibleRows(
      '/folder',
      sampleContents(),
      new Set(['/folder', '/folder/src'])
    )

    expect(rows.find((row) => row.path === '/folder/src/app.ts')?.parentPath).toBe('/folder/src')
    expect(rows.find((row) => row.path === '/folder/src')?.parentPath).toBe('/folder')
  })

  it('returns nothing when there is no root', () => {
    expect(collectVisibleRows(null, sampleContents(), new Set())).toEqual([])
  })

  it('returns nothing when the root contents have not loaded', () => {
    expect(collectVisibleRows('/folder', new Map(), new Set(['/folder']))).toEqual([])
  })

  it('skips a directory that is expanded but whose contents are missing', () => {
    const contents = new Map([['/folder', [entry('/folder/src', 'directory')]]])

    const rows = collectVisibleRows('/folder', contents, new Set(['/folder', '/folder/src']))

    expect(rows.map((row) => row.path)).toEqual(['/folder/src'])
  })
})

describe('resolveVerticalTarget', () => {
  const rows = collectVisibleRows(
    '/folder',
    sampleContents(),
    new Set(['/folder', '/folder/src'])
  )

  it('moves to the next visible row on down', () => {
    expect(resolveVerticalTarget(rows, '/folder/src/lib', 'down')).toBe('/folder/src/app.ts')
  })

  it('moves to the previous visible row on up', () => {
    expect(resolveVerticalTarget(rows, '/folder/src/app.ts', 'up')).toBe('/folder/src/lib')
  })

  it('stops at the last row instead of wrapping', () => {
    expect(resolveVerticalTarget(rows, '/folder/readme.md', 'down')).toBeNull()
  })

  it('stops at the first row instead of wrapping', () => {
    expect(resolveVerticalTarget(rows, '/folder/src', 'up')).toBeNull()
  })

  it('starts at the first row when nothing is selected and moving down', () => {
    expect(resolveVerticalTarget(rows, null, 'down')).toBe('/folder/src')
  })

  it('starts at the last row when nothing is selected and moving up', () => {
    expect(resolveVerticalTarget(rows, null, 'up')).toBe('/folder/readme.md')
  })

  it('starts from an end when the selected path is no longer in the tree', () => {
    expect(resolveVerticalTarget(rows, '/folder/deleted.ts', 'down')).toBe('/folder/src')
    expect(resolveVerticalTarget(rows, '/folder/deleted.ts', 'up')).toBe('/folder/readme.md')
  })

  it('does nothing when the tree is empty', () => {
    expect(resolveVerticalTarget([], null, 'down')).toBeNull()
  })
})

describe('resolveHorizontalTarget', () => {
  const expandedDirs = new Set(['/folder', '/folder/src'])
  const rows = collectVisibleRows('/folder', sampleContents(), expandedDirs)

  it('collapses an expanded directory on left', () => {
    expect(resolveHorizontalTarget(rows, expandedDirs, '/folder/src', 'left')).toEqual({
      kind: 'collapse',
      path: '/folder/src'
    })
  })

  it('moves to the parent from a file on left', () => {
    expect(resolveHorizontalTarget(rows, expandedDirs, '/folder/src/app.ts', 'left')).toEqual({
      kind: 'move',
      path: '/folder/src'
    })
  })

  it('moves to the parent from a collapsed directory on left', () => {
    expect(resolveHorizontalTarget(rows, expandedDirs, '/folder/src/lib', 'left')).toEqual({
      kind: 'move',
      path: '/folder/src'
    })
  })

  it('does nothing on left when the parent is the root, which has no row', () => {
    expect(resolveHorizontalTarget(rows, expandedDirs, '/folder/readme.md', 'left')).toEqual({
      kind: 'none'
    })
  })

  it('expands a collapsed directory on right', () => {
    expect(resolveHorizontalTarget(rows, expandedDirs, '/folder/src/lib', 'right')).toEqual({
      kind: 'expand',
      path: '/folder/src/lib'
    })
  })

  it('moves to the first child of an already expanded directory on right', () => {
    expect(resolveHorizontalTarget(rows, expandedDirs, '/folder/src', 'right')).toEqual({
      kind: 'move',
      path: '/folder/src/lib'
    })
  })

  it('opens a file on right', () => {
    expect(resolveHorizontalTarget(rows, expandedDirs, '/folder/readme.md', 'right')).toEqual({
      kind: 'open',
      path: '/folder/readme.md'
    })
  })

  it('does nothing on right when an expanded directory turned out to be empty', () => {
    const contents = new Map([
      ['/folder', [entry('/folder/empty', 'directory')]],
      ['/folder/empty', []]
    ])
    const emptyExpanded = new Set(['/folder', '/folder/empty'])
    const emptyRows = collectVisibleRows('/folder', contents, emptyExpanded)

    expect(resolveHorizontalTarget(emptyRows, emptyExpanded, '/folder/empty', 'right')).toEqual({
      kind: 'none'
    })
  })

  it('does nothing on right when an expanded directory has no loaded contents yet', () => {
    const contents = new Map([
      ['/folder', [entry('/folder/pending', 'directory'), entry('/folder/sibling.ts', 'file')]]
    ])
    const pendingExpanded = new Set(['/folder', '/folder/pending'])
    const pendingRows = collectVisibleRows('/folder', contents, pendingExpanded)

    expect(resolveHorizontalTarget(pendingRows, pendingExpanded, '/folder/pending', 'right')).toEqual({
      kind: 'none'
    })
  })

  it('does nothing when nothing is selected', () => {
    expect(resolveHorizontalTarget(rows, expandedDirs, null, 'left')).toEqual({ kind: 'none' })
    expect(resolveHorizontalTarget(rows, expandedDirs, null, 'right')).toEqual({ kind: 'none' })
  })

  it('does nothing when the selected path is no longer in the tree', () => {
    expect(resolveHorizontalTarget(rows, expandedDirs, '/folder/gone.ts', 'right')).toEqual({
      kind: 'none'
    })
  })
})
