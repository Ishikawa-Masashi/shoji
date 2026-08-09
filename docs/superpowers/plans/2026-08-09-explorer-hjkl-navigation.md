# エクスプローラーの h/j/k/l ナビゲーション 実装プラン

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ファイルエクスプローラーのツリーを、修飾キーなしの h/j/k/l で辿れるようにする。

**Architecture:** ツリー走査を `src/renderer/lib/file-tree-navigation.ts` の純関数に閉じ込め、ストアにも DOM にも触れさせない。h/l は「呼び出し側が何をすべきか」を値として返し、ストア操作は `FileExplorer.tsx` 側で行う。既存ストアが二重に持っている可視パス列挙も同じ関数に寄せる。

**Tech Stack:** TypeScript (strict), React 18, Zustand, Vitest + jsdom + Testing Library

## Global Constraints

- パッケージマネージャは bun。依存の追加はこのプランでは発生しない
- インデントはファイルごとに既存へ合わせる。`src/renderer/lib/` と `src/renderer/stores/` は 2 スペース + シングルクォート + セミコロンなし、`src/renderer/components/file-explorer/FileExplorer.tsx` はタブ + ダブルクォート + セミコロンあり
- `@renderer/*` ではなく、このディレクトリ群の既存コードに合わせて `@/` エイリアスを使う
- コメントは非自明な WHY のみ。WHAT は書かない
- `@ts-ignore` / `eslint-disable` / 空の `catch` によるエラー抑制は禁止
- コミットメッセージは日本語のコンベンショナルコミット
- 各タスクの最後に `bun run lint && bun run typecheck && bun run test` を通す

## ベースライン

`dev` ブランチの `bun run test` は `Tests 1444 passed | 5 skipped` で終了コード 0。既存の失敗を引き継いでいないことを前提にしてよい。

## ファイル構成

- **Create** `src/renderer/lib/file-tree-navigation.ts` — 可視行の列挙と、j/k/h/l の行き先判定。純関数のみ
- **Create** `src/renderer/lib/file-tree-navigation.test.ts` — 上記の単体テスト
- **Create** `src/renderer/components/file-explorer/FileTreeNode.test.tsx` — 行に付ける `data-tree-path` の回帰テスト
- **Modify** `src/renderer/stores/file-explorer-store.ts` — `selectPathRange` / `selectAll` の重複した列挙を新関数へ寄せる
- **Modify** `src/renderer/stores/file-explorer-store.test.ts` — 置き換え前に、範囲選択と全選択の振る舞いを固定するテストを足す
- **Modify** `src/renderer/components/file-explorer/FileTreeNode.tsx` — 行のルート要素に `data-tree-path` を追加
- **Modify** `src/renderer/components/file-explorer/FileExplorer.tsx` — h/j/k/l のキーハンドラとスクロール追従
- **Modify** `src/renderer/components/file-explorer/FileExplorer.test.tsx` — キーハンドラの統合テスト

---

### Task 1: 可視行の列挙と j/k の行き先

**Files:**
- Create: `src/renderer/lib/file-tree-navigation.ts`
- Test: `src/renderer/lib/file-tree-navigation.test.ts`

**Interfaces:**
- Consumes: `DirectoryEntry` (`@shared/types/filesystem.types`) — `{ name: string; path: string; type: 'file' | 'directory'; extension: string | null; size: number; modifiedAt: number }`
- Produces:
  - `interface VisibleTreeRow { path: string; type: 'file' | 'directory'; parentPath: string }`
  - `collectVisibleRows(rootPath: string | null, directoryContents: Map<string, DirectoryEntry[]>, expandedDirs: Set<string>): VisibleTreeRow[]`
  - `resolveVerticalTarget(rows: VisibleTreeRow[], currentPath: string | null, direction: 'down' | 'up'): string | null`

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/lib/file-tree-navigation.test.ts` を新規作成する。

```ts
import { describe, it, expect } from 'vitest'
import type { DirectoryEntry } from '@shared/types/filesystem.types'
import { collectVisibleRows, resolveVerticalTarget } from './file-tree-navigation'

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
```

- [ ] **Step 2: 失敗を確認する**

実行: `bunx vitest run src/renderer/lib/file-tree-navigation.test.ts`

期待: FAIL。`Failed to resolve import "./file-tree-navigation"`。

- [ ] **Step 3: 最小限の実装を書く**

`src/renderer/lib/file-tree-navigation.ts` を新規作成する。2 スペースインデント、シングルクォート、セミコロンなし。

```ts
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
```

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/lib/file-tree-navigation.test.ts`

期待: PASS。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/lib/file-tree-navigation.ts src/renderer/lib/file-tree-navigation.test.ts
git commit -m "feat(explorer): ツリーの可視行と上下移動先を算出する関数を追加する"
```

---

### Task 2: h / l の行き先判定

**Files:**
- Modify: `src/renderer/lib/file-tree-navigation.ts`
- Test: `src/renderer/lib/file-tree-navigation.test.ts`

**Interfaces:**
- Consumes: Task 1 の `VisibleTreeRow`, `collectVisibleRows`
- Produces:
  - `type HorizontalAction = { kind: 'collapse'; path: string } | { kind: 'expand'; path: string } | { kind: 'move'; path: string } | { kind: 'open'; path: string } | { kind: 'none' }`
  - `resolveHorizontalTarget(rows: VisibleTreeRow[], expandedDirs: Set<string>, currentPath: string | null, direction: 'left' | 'right'): HorizontalAction`

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/lib/file-tree-navigation.test.ts` の import 行に `resolveHorizontalTarget` を足す。

```ts
import {
  collectVisibleRows,
  resolveHorizontalTarget,
  resolveVerticalTarget
} from './file-tree-navigation'
```

そのうえで、ファイル末尾に次の describe を追加する。`entry` と `sampleContents` は Task 1 で定義済みのものをそのまま使う。

```ts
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
```

- [ ] **Step 2: 失敗を確認する**

実行: `bunx vitest run src/renderer/lib/file-tree-navigation.test.ts`

期待: FAIL。`resolveHorizontalTarget is not a function`。

- [ ] **Step 3: 最小限の実装を書く**

`src/renderer/lib/file-tree-navigation.ts` の末尾に追加する。

```ts
/**
 * What a horizontal press should cause. Returning the intent rather than
 * performing it keeps this decision testable without a store or a DOM.
 */
export type HorizontalAction =
  | { kind: 'collapse'; path: string }
  | { kind: 'expand'; path: string }
  | { kind: 'move'; path: string }
  | { kind: 'open'; path: string }
  | { kind: 'none' }

const NO_ACTION: HorizontalAction = { kind: 'none' }

/** Where `h` / `l` lead. */
export function resolveHorizontalTarget(
  rows: VisibleTreeRow[],
  expandedDirs: Set<string>,
  currentPath: string | null,
  direction: 'left' | 'right'
): HorizontalAction {
  if (currentPath === null) return NO_ACTION

  const index = rows.findIndex((row) => row.path === currentPath)
  if (index === -1) return NO_ACTION

  const row = rows[index]
  const isExpandedDirectory = row.type === 'directory' && expandedDirs.has(row.path)

  if (direction === 'left') {
    if (isExpandedDirectory) return { kind: 'collapse', path: row.path }
    // The root has no row of its own, so a top-level entry has nowhere to go.
    return rows.some((candidate) => candidate.path === row.parentPath)
      ? { kind: 'move', path: row.parentPath }
      : NO_ACTION
  }

  if (row.type === 'file') return { kind: 'open', path: row.path }
  if (!isExpandedDirectory) return { kind: 'expand', path: row.path }

  // An expanded directory's first child is always the row right below it.
  const child = rows[index + 1]
  return child && child.parentPath === row.path ? { kind: 'move', path: child.path } : NO_ACTION
}
```

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/lib/file-tree-navigation.test.ts`

期待: PASS。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/lib/file-tree-navigation.ts src/renderer/lib/file-tree-navigation.test.ts
git commit -m "feat(explorer): ツリーの左右移動先を算出する関数を追加する"
```

---

### Task 3: ストアの重複した可視パス列挙を寄せる

`selectPathRange` と `selectAll` は、それぞれローカル関数 `collectPaths` として同じ列挙を持っている。今回 3 つ目を作らないよう、両方を `collectVisibleRows` に置き換える。

**先にテストを足すのは、この 2 つの振る舞いを固定するテストが今存在しないため。** 置き換えの前後で振る舞いが変わらないことを、このテストが担保する。

**Files:**
- Modify: `src/renderer/stores/file-explorer-store.ts:305-367`
- Test: `src/renderer/stores/file-explorer-store.test.ts`

**Interfaces:**
- Consumes: Task 1 の `collectVisibleRows`
- Produces: なし（既存の公開インターフェースは変わらない）

- [ ] **Step 1: 現在の振る舞いを固定するテストを書く**

`src/renderer/stores/file-explorer-store.test.ts` の末尾、最後の閉じ括弧の直前に次の describe を追加する。既存ファイルは 2 スペースインデント、シングルクォート。

```ts
  describe('visible-path selection', () => {
    function seedTree(): void {
      useFileExplorerStore.setState({
        rootPath: '/folder',
        expandedDirs: new Set(['/folder', '/folder/src']),
        directoryContents: new Map<string, DirectoryEntry[]>([
          [
            '/folder',
            [
              {
                name: 'src',
                path: '/folder/src',
                type: 'directory',
                extension: null,
                size: 0,
                modifiedAt: 0
              },
              {
                name: 'readme.md',
                path: '/folder/readme.md',
                type: 'file',
                extension: '.md',
                size: 0,
                modifiedAt: 0
              }
            ]
          ],
          [
            '/folder/src',
            [
              {
                name: 'lib',
                path: '/folder/src/lib',
                type: 'directory',
                extension: null,
                size: 0,
                modifiedAt: 0
              },
              {
                name: 'app.ts',
                path: '/folder/src/app.ts',
                type: 'file',
                extension: '.ts',
                size: 0,
                modifiedAt: 0
              }
            ]
          ],
          [
            '/folder/src/lib',
            [
              {
                name: 'deep.ts',
                path: '/folder/src/lib/deep.ts',
                type: 'file',
                extension: '.ts',
                size: 0,
                modifiedAt: 0
              }
            ]
          ]
        ])
      })
    }

    it('selects every visible path, skipping collapsed children', () => {
      seedTree()

      useFileExplorerStore.getState().selectAll()

      expect([...useFileExplorerStore.getState().selectedPaths]).toEqual([
        '/folder/src',
        '/folder/src/lib',
        '/folder/src/app.ts',
        '/folder/readme.md'
      ])
    })

    it('selects the visible range between two paths in display order', () => {
      seedTree()

      useFileExplorerStore.getState().selectPathRange('/folder/src/lib', '/folder/readme.md')

      expect([...useFileExplorerStore.getState().selectedPaths]).toEqual([
        '/folder/src/lib',
        '/folder/src/app.ts',
        '/folder/readme.md'
      ])
      expect(useFileExplorerStore.getState().lastClickedPath).toBe('/folder/readme.md')
    })

    it('selects the same range when the endpoints are given in reverse', () => {
      seedTree()

      useFileExplorerStore.getState().selectPathRange('/folder/readme.md', '/folder/src/lib')

      expect([...useFileExplorerStore.getState().selectedPaths]).toEqual([
        '/folder/src/lib',
        '/folder/src/app.ts',
        '/folder/readme.md'
      ])
    })

    it('leaves the selection alone when an endpoint is not visible', () => {
      seedTree()
      useFileExplorerStore.setState({ selectedPaths: new Set(['/folder/readme.md']) })

      useFileExplorerStore.getState().selectPathRange('/folder/src/lib/deep.ts', '/folder/readme.md')

      expect([...useFileExplorerStore.getState().selectedPaths]).toEqual(['/folder/readme.md'])
    })
  })
```

- [ ] **Step 2: 現行実装でテストが通ることを確認する**

実行: `bunx vitest run src/renderer/stores/file-explorer-store.test.ts`

期待: PASS。ここで落ちる場合は、置き換えではなく既存挙動の読み違いなので、テストの期待値を実装に合わせて直してから次へ進む。

- [ ] **Step 3: 重複した列挙を共通関数へ置き換える**

`src/renderer/stores/file-explorer-store.ts` の import 群に追加する。

```ts
import { collectVisibleRows } from '@/lib/file-tree-navigation'
```

`selectPathRange`（現在の 305-344 行）を次で置き換える。

```ts
  selectPathRange: (fromPath: string, toPath: string): void => {
    const normalizedFrom = normalizePath(fromPath)
    const normalizedTo = normalizePath(toPath)
    const { directoryContents, rootPath, expandedDirs } = get()

    const allPaths = collectVisibleRows(rootPath, directoryContents, expandedDirs).map(
      (row) => row.path
    )

    const fromIndex = allPaths.indexOf(normalizedFrom)
    const toIndex = allPaths.indexOf(normalizedTo)

    if (fromIndex === -1 || toIndex === -1) return

    const start = Math.min(fromIndex, toIndex)
    const end = Math.max(fromIndex, toIndex)

    const newSet = new Set(get().selectedPaths)
    for (let i = start; i <= end; i++) {
      newSet.add(allPaths[i])
    }

    set({ selectedPaths: newSet, lastClickedPath: normalizedTo })
  },
```

`selectAll`（現在の 346-367 行）を次で置き換える。

```ts
  selectAll: (): void => {
    const { directoryContents, rootPath, expandedDirs } = get()
    const allPaths = collectVisibleRows(rootPath, directoryContents, expandedDirs).map(
      (row) => row.path
    )

    set({ selectedPaths: new Set(allPaths) })
  },
```

- [ ] **Step 4: 振る舞いが変わっていないことを確認する**

実行: `bunx vitest run src/renderer/stores/file-explorer-store.test.ts`

期待: PASS。Step 1 で足したテストを含め、すべて通ること。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/stores/file-explorer-store.ts src/renderer/stores/file-explorer-store.test.ts
git commit -m "refactor(explorer): 可視パスの列挙をストアから共通関数へ寄せる"
```

---

### Task 4: ツリー行にパス属性を付ける

カーソル移動後に該当行へスクロールするため、DOM から行を引ける目印を付ける。ref のレジストリを持たずに済み、この属性はテストからの参照にも使える。

**Files:**
- Modify: `src/renderer/components/file-explorer/FileTreeNode.tsx:90-105`
- Test: `src/renderer/components/file-explorer/FileTreeNode.test.tsx`（新規）

**Interfaces:**
- Consumes: なし
- Produces: ツリー行の DOM 属性 `data-tree-path="<entry.path>"`

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/components/file-explorer/FileTreeNode.test.tsx` を新規作成する。2 スペースインデント、シングルクォート。

`FileTreeNode` は `usePaneDnd` を呼ぶため、そのフックだけモックする。

```tsx
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import type { DirectoryEntry } from '@shared/types/filesystem.types'
import { FileTreeNode } from './FileTreeNode'

vi.mock('@/hooks/use-pane-dnd', () => ({
  usePaneDnd: () => ({ startFileDrag: vi.fn() })
}))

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

function renderNode(target: DirectoryEntry): HTMLElement {
  const { container } = render(
    <FileTreeNode
      entry={target}
      depth={0}
      isExpanded={false}
      isSelected={false}
      isLoading={false}
      onToggle={vi.fn()}
      onSelect={vi.fn()}
      onContextMenu={vi.fn()}
    />
  )
  return container
}

describe('FileTreeNode', () => {
  it('tags a file row with its path so navigation can find it in the DOM', () => {
    const container = renderNode(entry('/folder/readme.md', 'file'))

    expect(container.querySelector('[data-tree-path="/folder/readme.md"]')).not.toBeNull()
  })

  it('tags a directory row with its path', () => {
    const container = renderNode(entry('/folder/src', 'directory'))

    expect(container.querySelector('[data-tree-path="/folder/src"]')).not.toBeNull()
  })
})
```

- [ ] **Step 2: 失敗を確認する**

実行: `bunx vitest run src/renderer/components/file-explorer/FileTreeNode.test.tsx`

期待: FAIL。`expected null not to be null`。

- [ ] **Step 3: 属性を追加する**

`src/renderer/components/file-explorer/FileTreeNode.tsx` の行のルート `div`（90 行目から始まる要素）に属性を 1 つ足す。既存の props の並びは変えない。

```tsx
      <div
        data-tree-path={entry.path}
        className={cn(
          'group relative flex items-center h-7 cursor-pointer text-sm hover:bg-secondary/50 transition-colors select-none',
          isSelected && 'bg-accent text-accent-foreground'
        )}
```

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/components/file-explorer/FileTreeNode.test.tsx`

期待: PASS。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/components/file-explorer/FileTreeNode.tsx src/renderer/components/file-explorer/FileTreeNode.test.tsx
git commit -m "feat(explorer): ツリー行に自身のパスを属性として持たせる"
```

---

### Task 5: h/j/k/l のキーハンドリング

**Files:**
- Modify: `src/renderer/components/file-explorer/FileExplorer.tsx`
- Test: `src/renderer/components/file-explorer/FileExplorer.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `collectVisibleRows` / `resolveVerticalTarget`、Task 2 の `resolveHorizontalTarget`、Task 4 の `data-tree-path`
- Produces: なし（外に出るインターフェースはない）

**注意:** このファイルは**タブインデント、ダブルクォート、セミコロンあり**。`src/renderer/lib/` とはスタイルが違うので、貼り付け時に混ぜないこと。

**注意:** `FileExplorer.test.tsx` は `./FileTreeNode` を丸ごとモックしているため、テスト内の行に `data-tree-path` は付かない。スクロール追従はこのテストでは検証できない（`querySelector` が null を返し、何も起きないだけ）。属性の存在は Task 4 が担保している。

- [ ] **Step 1: モック状態に不足しているフィールドを足す**

実装は `expandedDirs` と `lastClickedPath` を `useFileExplorer()` から読む。どちらも `mockExplorerState` に存在しないため、先に足す。

`src/renderer/components/file-explorer/FileExplorer.test.tsx` の `mockExplorerState` 定義に 2 行追加する。

```ts
const mockExplorerState = {
  rootPath: null as string | null,
  expandedDirs: new Set<string>(),
  lastClickedPath: null as string | null,
  directoryContents: new Map<string, Array<{ path: string; name: string; type: 'file' | 'directory' }>>(),
```

`beforeEach` にもリセットを 2 行足す。`mockExplorerState.rootPath = null` の直後に置く。

```ts
  mockExplorerState.expandedDirs = new Set<string>()
  mockExplorerState.lastClickedPath = null
```

- [ ] **Step 2: 失敗するテストを書く**

同ファイルの `describe('FileExplorer', ...)` の中、最後の `it` の後ろに次を追加する。

```tsx
  describe('h/j/k/l navigation', () => {
    function renderFocusedTree(cursorPath: string | null = null): void {
      mockExplorerState.rootPath = '/folder'
      mockExplorerState.lastClickedPath = cursorPath
      mockExplorerState.directoryContents = new Map([
        ['/folder', [
          { path: '/folder/src', name: 'src', type: 'directory' },
          { path: '/folder/readme.md', name: 'readme.md', type: 'file' }
        ]],
        ['/folder/src', [
          { path: '/folder/src/app.ts', name: 'app.ts', type: 'file' }
        ]]
      ])

      render(<FileExplorer />)
      document.getElementById('file-explorer-panel')!.focus()
    }

    it('moves the selection down the visible rows on j', () => {
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'j' })

      expect(mockSelectPath).toHaveBeenCalledWith('/folder/readme.md')
    })

    it('moves the selection up the visible rows on k', () => {
      renderFocusedTree('/folder/readme.md')

      fireEvent.keyDown(document, { key: 'k' })

      expect(mockSelectPath).toHaveBeenCalledWith('/folder/src')
    })

    it('starts at the first row on j when nothing is selected', () => {
      renderFocusedTree()

      fireEvent.keyDown(document, { key: 'j' })

      expect(mockSelectPath).toHaveBeenCalledWith('/folder/src')
    })

    it('expands a collapsed directory on l', () => {
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'l' })

      expect(mockToggleDirectory).toHaveBeenCalledWith('/folder/src')
    })

    it('collapses an expanded directory on h', () => {
      mockExplorerState.expandedDirs = new Set(['/folder', '/folder/src'])
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'h' })

      expect(mockToggleDirectory).toHaveBeenCalledWith('/folder/src')
    })

    it('moves to the parent directory on h', () => {
      mockExplorerState.expandedDirs = new Set(['/folder', '/folder/src'])
      renderFocusedTree('/folder/src/app.ts')

      fireEvent.keyDown(document, { key: 'h' })

      expect(mockSelectPath).toHaveBeenCalledWith('/folder/src')
    })

    it('does not move above the root on h', () => {
      renderFocusedTree('/folder/readme.md')

      fireEvent.keyDown(document, { key: 'h' })

      expect(mockSelectPath).not.toHaveBeenCalled()
      expect(mockToggleDirectory).not.toHaveBeenCalled()
    })

    it('opens a file as a preview on l', async () => {
      renderFocusedTree('/folder/readme.md')

      fireEvent.keyDown(document, { key: 'l' })

      await waitFor(() => {
        expect(mockOpenFile).toHaveBeenCalledWith('/folder/readme.md')
        expect(mockAddEditorTab).toHaveBeenCalledWith('/folder/readme.md', { preview: true })
      })
    })

    it('ignores the keys while focus is outside the explorer', () => {
      renderFocusedTree('/folder/src')
      document.getElementById('file-explorer-panel')!.blur()

      fireEvent.keyDown(document, { key: 'j' })

      expect(mockSelectPath).not.toHaveBeenCalled()
    })

    it('ignores the keys while search results are showing', () => {
      mockExplorerState.searchQuery = 'term'
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'j' })

      expect(mockSelectPath).not.toHaveBeenCalled()
    })

    it('leaves the modified keys to cross-region focus movement', () => {
      renderFocusedTree('/folder/src')

      fireEvent.keyDown(document, { key: 'j', altKey: true })
      fireEvent.keyDown(document, { key: 'l', ctrlKey: true })

      expect(mockSelectPath).not.toHaveBeenCalled()
      expect(mockToggleDirectory).not.toHaveBeenCalled()
    })
  })
```

- [ ] **Step 3: 失敗を確認する**

実行: `bunx vitest run src/renderer/components/file-explorer/FileExplorer.test.tsx`

期待: FAIL。`moves the selection down the visible rows on j` などで `mockSelectPath` が呼ばれていない。

- [ ] **Step 4: import と状態の読み出しを足す**

`src/renderer/components/file-explorer/FileExplorer.tsx` の import 群に追加する。

```tsx
import {
	collectVisibleRows,
	resolveHorizontalTarget,
	resolveVerticalTarget,
} from "@/lib/file-tree-navigation";
```

`useFileExplorer()` の分割代入に 2 つ足す。`rootPath,` の直後に置く。

```tsx
		rootPath,
		expandedDirs,
		lastClickedPath,
		directoryContents,
```

- [ ] **Step 5: 移動処理を書く**

`handleNodeClick` の定義の後、キーボードショートカットの `useEffect` の前に次を追加する。タブインデント、ダブルクォート、セミコロンあり。

```tsx
	/**
	 * Keep the cursor row on screen after a keyboard move.
	 *
	 * Reading the row out of the DOM by its path avoids keeping a ref for every
	 * node; a miss simply means the row is not painted, and skipping the scroll
	 * is the right outcome there.
	 */
	const revealRow = useCallback((path: string) => {
		const row = containerRef.current?.querySelector<HTMLElement>(
			`[data-tree-path="${CSS.escape(path)}"]`,
		);
		row?.scrollIntoView({ block: "nearest" });
	}, []);

	const navigateTree = useCallback(
		(key: "h" | "j" | "k" | "l") => {
			const rows = collectVisibleRows(rootPath, directoryContents, expandedDirs);

			if (key === "j" || key === "k") {
				const target = resolveVerticalTarget(
					rows,
					lastClickedPath,
					key === "j" ? "down" : "up",
				);
				if (target) {
					selectPath(target);
					revealRow(target);
				}
				return;
			}

			const action = resolveHorizontalTarget(
				rows,
				expandedDirs,
				lastClickedPath,
				key === "h" ? "left" : "right",
			);

			switch (action.kind) {
				case "collapse":
				case "expand":
					void toggleDirectory(action.path);
					break;
				case "move":
					selectPath(action.path);
					revealRow(action.path);
					break;
				case "open":
					void handleSelect(action.path, true);
					break;
				case "none":
					break;
			}
		},
		[
			rootPath,
			directoryContents,
			expandedDirs,
			lastClickedPath,
			selectPath,
			toggleDirectory,
			handleSelect,
			revealRow,
		],
	);
```

- [ ] **Step 6: キーハンドラに分岐を足す**

同ファイルの `handleKeyDown` の中、入力欄ガード（`e.target instanceof HTMLTextAreaElement` の閉じ括弧）の直後、`// Ctrl+A: Select all` の直前に次を挿入する。

```tsx
			// h/j/k/l: tree navigation.
			//
			// Gated harder than the shortcuts below. A bare letter must not fire
			// from the body-focus fallback those shortcuts allow, ⌥H/J/K/L already
			// means "move between regions", and the search view paints a different
			// list than the tree these rows come from.
			if (
				(e.key === "h" || e.key === "j" || e.key === "k" || e.key === "l") &&
				!e.ctrlKey &&
				!e.metaKey &&
				!e.altKey &&
				!e.shiftKey &&
				!isSearchActive &&
				containerRef.current?.contains(document.activeElement)
			) {
				e.preventDefault();
				navigateTree(e.key);
				return;
			}
```

同じ `useEffect` の依存配列に 2 つ足す。`rootPath,` の後ろに置く。

```tsx
		rootPath,
		navigateTree,
		isSearchActive,
	]);
```

- [ ] **Step 7: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/components/file-explorer/FileExplorer.test.tsx`

期待: PASS。新規の 11 件を含め、既存テストもすべて通ること。

- [ ] **Step 8: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/components/file-explorer/FileExplorer.tsx src/renderer/components/file-explorer/FileExplorer.test.tsx
git commit -m "feat(explorer): h/j/k/l でファイルツリーを辿れるようにする"
```

---

### Task 6: 実機確認

自動テストは jsdom 上で `FileTreeNode` をモックしているため、スクロール追従と実際のフォーカス経路だけは通っていない。ここだけ手で確認する。

**Files:** なし（コード変更なし）

**Interfaces:**
- Consumes: Task 5 までの全変更
- Produces: なし

- [ ] **Step 1: アプリを起動する**

実行: `bun run dev`

Rust のビルドを伴うため、初回は数分かかる。

- [ ] **Step 2: 挙動を確認する**

エクスプローラーの行をクリックして選択を作り、そのうえで確認する。

1. `j` / `k` で選択が 1 行ずつ動き、端で止まる
2. 閉じたディレクトリで `l` を押すと展開し、もう一度押すと最初の子へ移る
3. 展開中のディレクトリで `h` を押すと閉じ、ファイル上で `h` を押すと親ディレクトリへ移る
4. ファイル上で `l` を押すとエディタにプレビューで開く
5. `j` を押し続けて選択が表示領域の下端を越えると、リストがスクロールして追従する
6. 検索ボックスに文字を入力している間、`j` を押しても文字が入力されるだけで選択は動かない
7. `⌥J` は今までどおり領域間のフォーカス移動として働く

- [ ] **Step 3: 結果を報告する**

想定と違う挙動があれば、どのステップがどう違ったかを添えて報告する。全て想定どおりならその旨を報告する。
