# キーボードによる領域間フォーカス移動 実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** アクティビティバー・左サイドバー・エディタペイン・ターミナルドック・右サイドバーの間を `⌘⌥H/J/K/L`（Windows・Linux では `Ctrl+Alt+H/J/K/L`）だけで行き来できるようにする。

**Architecture:** 領域の隣接関係は DOM の矩形から幾何的に求める。スコアリングは素のオブジェクト `{left, top, right, bottom}` を受け取る純関数として切り出し、`getBoundingClientRect()` を読むアダプタを一枚だけ被せる。領域はモジュールレベルのレジストリに ref コールバックで自己登録し、アンマウントで自動的に外れる。これにより「非表示の領域はスキップする」が副産物として成立する。

**Tech Stack:** React 18 / TypeScript (strict) / Zustand / Vitest + jsdom / @testing-library/react / bun

**元となる設計:** `docs/superpowers/specs/2026-08-08-keyboard-region-navigation-design.md`

## Global Constraints

- パッケージマネージャは **bun**。`npm install` は禁止（追跡外の `package-lock.json` が生成され依存が二重化する）。新しい依存は追加しない。
- 各タスクの完了前に `bun run lint` / `bun run typecheck` / `bun run test` の 3 つを通す。
- TypeScript は strict。`@ts-ignore` / `eslint-disable` / 空の `catch` によるエラー抑制は禁止。
- コンポーネントやストアから Tauri API を直接呼ばない。`src/renderer/lib/` のアダプタ経由。
- テストは実装と同じディレクトリに `*.test.ts` / `*.test.tsx` として置く。環境は jsdom。
- コミットはコンベンショナルコミット形式、メッセージは日本語、1 コミット 1 変更。
- **ファイルごとの整形規則が異なる。触るファイルの既存スタイルに合わせること。**
  - `src/renderer/types/settings.ts`、`src/renderer/layouts/WorkspaceLayout.tsx`、`src/renderer/components/workspace/PaneContent.tsx` — タブインデント、ダブルクォート
  - `src/renderer/stores/keyboard-shortcuts-store.ts`、`src/renderer/components/sidebar/*.tsx`、`src/renderer/components/git/*.tsx`、`src/renderer/components/terminal-panel/TerminalPanel.tsx` — 2 スペースインデント、シングルクォート
  - 新規ファイルは 2 スペースインデント、シングルクォート、セミコロンなし（`src/renderer/lib/` の既存ファイルに倣う）
- 新規コードのパスエイリアスは `@/`（= `src/renderer`）を使う。`vitest.config.ts` と `tsconfig.web.json` の解決先が一致している。

## File Structure

**新規作成**

| ファイル | 責務 |
| --- | --- |
| `src/renderer/lib/spatial-navigation.ts` | 矩形の集合から進行方向の隣を選ぶ純関数。DOM に触れない |
| `src/renderer/lib/spatial-navigation.test.ts` | 上記のテスト |
| `src/renderer/lib/focus-regions.ts` | 領域レジストリと領域 ID の定義 |
| `src/renderer/lib/focus-regions.test.ts` | 上記のテスト |
| `src/renderer/lib/focus-navigation.ts` | `getBoundingClientRect` を読むアダプタと着地処理 |
| `src/renderer/lib/focus-navigation.test.ts` | 上記のテスト |
| `src/renderer/hooks/use-focus-region.ts` | 領域を登録する ref コールバックを返すフック |
| `src/renderer/hooks/use-focus-region.test.tsx` | 上記のテスト |
| `src/renderer/components/git/GitChangesView.test.tsx` | Git ビューの矢印ナビのテスト |

**変更**

| ファイル | 変更内容 |
| --- | --- |
| `src/renderer/stores/keyboard-shortcuts-store.ts` | `matchesShortcut` のエイリアス修正、`SHORTCUT_PRIORITY` に 4 件追加 |
| `src/renderer/stores/keyboard-shortcuts-store.test.ts` | エイリアスの回帰テスト追加 |
| `src/renderer/types/settings.ts` | `DEFAULT_KEYBOARD_SHORTCUTS` に 4 件追加 |
| `src/renderer/layouts/WorkspaceLayout.tsx` | ショートカット処理の追加、ターミナルドックの領域登録 |
| `src/renderer/components/sidebar/ActivityBar.tsx` | 領域登録、roving tabindex、矢印ナビ |
| `src/renderer/components/sidebar/ActivityBar.test.tsx` | 矢印ナビのテスト追加 |
| `src/renderer/components/sidebar/SidebarShell.tsx` | 領域登録 |
| `src/renderer/components/sidebar/RightSidebar.tsx` | 領域登録 |
| `src/renderer/components/workspace/PaneContent.tsx` | 領域登録、`tabIndex={-1}` |
| `src/renderer/components/file-explorer/FileExplorer.tsx` | `data-focus-target` 属性の追加 |
| `src/renderer/components/agent/AgentPanel.tsx` | 入力欄に `data-focus-target` 属性の追加 |
| `src/renderer/components/terminal/KeepAliveConnectedTerminal.tsx` | 表示中のターミナルに `data-active-surface` 属性の追加 |
| `src/renderer/components/git/GitChangesView.tsx` | ファイル一覧の矢印ナビと `data-focus-target` |

---

## Task 0: ベースラインのテスト失敗を解消する

このブランチでは、全アサーションが通るにもかかわらず `bun run test` が exit 1 になる。後続タスクの合格判定を信頼できるものにするため先に解消する。

原因: `WorkspaceLayout.close-persistence.test.tsx` の `@/lib/api` モックが `persistenceApi` に `flushPendingWrites` しか持たない。レイアウトがマウントするキーボードショートカット読み込みの effect が `persistenceApi.read` を呼ぶため、未処理の Promise rejection が 4 件発生する。

**プロダクションコードは変更しない。テストのモックを実際の使われ方に合わせるだけ。**

**Files:**
- Modify: `src/renderer/layouts/WorkspaceLayout.close-persistence.test.tsx:272-274`

**Interfaces:**
- Consumes: なし
- Produces: なし

- [ ] **Step 1: 現状の失敗を確認する**

実行: `bun run test`

期待: `Tests 1355 passed | 5 skipped`、しかし `Vitest caught 4 unhandled errors` と `TypeError: persistenceApi.read is not a function` が出て終了コードは 1。

- [ ] **Step 2: モックを実際の使われ方に合わせる**

`src/renderer/layouts/WorkspaceLayout.close-persistence.test.tsx` の 272-274 行目を置き換える。ファイルは 2 スペースインデント、シングルクォート。

`useKeyboardShortcutsLoader` は `read` を呼び、ショートカットの更新経路は `write` と `writeDebounced` を呼ぶ。3 つとも解決済みの Promise を返させ、レイアウトのマウントが未処理 rejection を生まないようにする。

```ts
  persistenceApi: {
    flushPendingWrites: mockFlushPendingWrites,
    // The layout mounts the keyboard-shortcut loader, which reads settings on
    // mount. Without these the effect rejects and vitest fails the run even
    // though every assertion in this file passes.
    read: vi.fn(() => Promise.resolve({ success: true, data: null })),
    write: vi.fn(() => Promise.resolve({ success: true, data: undefined })),
    writeDebounced: vi.fn(() => Promise.resolve({ success: true, data: undefined }))
  }
```

- [ ] **Step 3: 解消を確認する**

実行: `bun run test`

期待: `Tests 1355 passed | 5 skipped`、`Unhandled Errors` の節が出ないこと、終了コードが 0 であること。

- [ ] **Step 4: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/layouts/WorkspaceLayout.close-persistence.test.tsx
git commit -m "test(workspace): api モックの不足で未処理 rejection が出る問題を解消する"
```

---

## Task 1: macOS 修飾キーエイリアスの修正

新しいショートカットが `alt` を含むため、この修正を先に入れないと macOS で一切発火しない。既存のショートカットに `alt` を使うものが無いため今まで表面化していなかった。

**Files:**
- Modify: `src/renderer/stores/keyboard-shortcuts-store.ts:200-221`
- Test: `src/renderer/stores/keyboard-shortcuts-store.test.ts`（`describe('matchesShortcut')` ブロックの末尾、288 行目付近）

**Interfaces:**
- Consumes: なし
- Produces: `matchesShortcut(e: KeyboardEvent, shortcutKey: string): boolean` の挙動変更のみ。シグネチャは不変

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/components/git/...` ではなく `src/renderer/stores/keyboard-shortcuts-store.test.ts` の `describe('matchesShortcut', ...)` ブロック内、`'should match ctrl+k against ctrl+k directly (non-macOS)'` の直後に追加する。

既存テストと同じく、`isMac` をモックせず実際の値で分岐する方式に合わせる。

```ts
  it('should match cmd+alt+h against alt+ctrl+h on macOS (alias past a leading alt)', async () => {
    const { isMac: currentIsMac } = await import('@/lib/platform')
    const event = new KeyboardEvent('keydown', { key: 'h', altKey: true, metaKey: true })
    // Modifiers are emitted alt → cmd/ctrl → shift, so the command modifier is
    // not the leading token here.
    expect(normalizeKeyEvent(event)).toBe('alt+cmd+h')
    expect(matchesShortcut(event, 'alt+ctrl+h')).toBe(currentIsMac)
  })

  it('should keep matching alt+ctrl+h literally off macOS', async () => {
    const { isMac: currentIsMac } = await import('@/lib/platform')
    const event = new KeyboardEvent('keydown', { key: 'h', altKey: true, ctrlKey: true })
    // On macOS a bare Ctrl is the shell passthrough modifier and must not fire.
    expect(matchesShortcut(event, 'alt+ctrl+h')).toBe(!currentIsMac)
  })

  it('should not rewrite a key that merely contains the modifier names', () => {
    const event = new KeyboardEvent('keydown', { key: '-', altKey: true, ctrlKey: true })
    expect(normalizeKeyEvent(event)).toBe('alt+ctrl+-')
  })
```

- [ ] **Step 2: テストが失敗することを確認する**

実行: `bunx vitest run src/renderer/stores/keyboard-shortcuts-store.test.ts -t "alias past a leading alt"`

期待: macOS では FAIL（`expected false to be true`）。macOS 以外では PASS してしまうため、その場合は Step 3 の実装後に全テストが通ることだけを確認する。

- [ ] **Step 3: 実装する**

`src/renderer/stores/keyboard-shortcuts-store.ts` の `matchesShortcut` を次で置き換える。ファイルは 2 スペースインデント、シングルクォート。

```ts
/**
 * Swap every `cmd` token for `ctrl` and vice-versa.
 *
 * Modifiers are emitted in the order `alt → cmd/ctrl → shift`, so the command
 * modifier is not always the leading token: ⌘⌥H normalizes to `alt+cmd+h`.
 * Rewriting only a leading token therefore missed every binding that also uses
 * alt, which is why none of them fired on macOS.
 *
 * Splitting on `+` is safe: `normalizeKeyEvent` folds a literal `+` into `=`,
 * and it returns before appending a key when only modifiers are held, so
 * neither `cmd` nor `ctrl` can appear as the key itself.
 */
function swapCommandModifier(key: string): string {
  return key
    .split('+')
    .map((part) => (part === 'cmd' ? 'ctrl' : part === 'ctrl' ? 'cmd' : part))
    .join('+')
}

// Helper: Check if a keyboard event matches a shortcut key.
//
// Platform-aware matching:
//   - Config stores keys in 'ctrl+...' format (backward compatible).
//   - On macOS, 'cmd' from normalizeKeyEvent also matches a 'ctrl' config entry.
//   - On Windows/Linux, matching is exact.
export function matchesShortcut(e: KeyboardEvent, shortcutKey: string): boolean {
  // On macOS, Ctrl+... (without ⌘) is the shell passthrough modifier.
  // It must never trigger app shortcuts — only ⌘+... does.
  // This mirrors the passthrough guard in ConnectedTerminal.tsx.
  if (isMac && e.ctrlKey && !e.metaKey) return false

  const normalized = normalizeKeyEvent(e)
  if (normalized === shortcutKey) return true

  if (isMac) return swapCommandModifier(normalized) === shortcutKey

  return false
}
```

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/stores/keyboard-shortcuts-store.test.ts`

期待: 全 PASS。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/stores/keyboard-shortcuts-store.ts src/renderer/stores/keyboard-shortcuts-store.test.ts
git commit -m "fix(shortcuts): alt を含むショートカットが macOS で発火しない問題を修正"
```

---

## Task 2: 空間ナビゲーションの純関数

**Files:**
- Create: `src/renderer/lib/spatial-navigation.ts`
- Test: `src/renderer/lib/spatial-navigation.test.ts`

**Interfaces:**
- Consumes: なし
- Produces:
  - `type NavDirection = 'left' | 'right' | 'up' | 'down'`
  - `interface NavRect { left: number; top: number; right: number; bottom: number }`
  - `interface NavCandidate { id: string; rect: NavRect }`
  - `findNeighbor(from: NavRect, candidates: NavCandidate[], direction: NavDirection): string | null`

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/lib/spatial-navigation.test.ts` を作成する。

```ts
import { describe, it, expect } from 'vitest'
import { findNeighbor } from './spatial-navigation'
import type { NavCandidate } from './spatial-navigation'

/** A 100x100 tile whose top-left corner is at (x, y). */
function tile(id: string, x: number, y: number): NavCandidate {
  return { id, rect: { left: x, top: y, right: x + 100, bottom: y + 100 } }
}

const origin = { left: 200, top: 0, right: 300, bottom: 100 }

describe('findNeighbor', () => {
  it('returns null when nothing lies in the requested direction', () => {
    expect(findNeighbor(origin, [tile('right', 400, 0)], 'left')).toBeNull()
  })

  it('picks the nearest candidate in the direction of travel', () => {
    const candidates = [tile('far', 0, 0), tile('near', 100, 0)]
    expect(findNeighbor(origin, candidates, 'left')).toBe('near')
  })

  it('prefers a candidate that overlaps perpendicularly over a nearer one that does not', () => {
    const candidates = [
      tile('beside', 0, 0), // shares the origin's rows, but further away
      tile('above', 100, -300) // closer horizontally, no shared row
    ]
    expect(findNeighbor(origin, candidates, 'left')).toBe('beside')
  })

  it('falls back to non-overlapping candidates when none overlaps', () => {
    expect(findNeighbor(origin, [tile('above', 100, -300)], 'left')).toBe('above')
  })

  it('treats a flush edge as being in the direction of travel', () => {
    expect(findNeighbor(origin, [tile('flush', 100, 0)], 'left')).toBe('flush')
  })

  it('breaks ties by id so registration order cannot change the result', () => {
    const candidates = [tile('zulu', 100, 0), tile('alpha', 100, 0)]
    expect(findNeighbor(origin, candidates, 'left')).toBe('alpha')
  })

  it('navigates downwards', () => {
    const candidates = [tile('below', 200, 100), tile('above', 200, -100)]
    expect(findNeighbor(origin, candidates, 'down')).toBe('below')
  })

  it('navigates upwards', () => {
    const candidates = [tile('below', 200, 100), tile('above', 200, -100)]
    expect(findNeighbor(origin, candidates, 'up')).toBe('above')
  })

  it('navigates rightwards', () => {
    expect(findNeighbor(origin, [tile('right', 300, 0)], 'right')).toBe('right')
  })

  it('returns null for an empty candidate list', () => {
    expect(findNeighbor(origin, [], 'down')).toBeNull()
  })
})
```

- [ ] **Step 2: テストが失敗することを確認する**

実行: `bunx vitest run src/renderer/lib/spatial-navigation.test.ts`

期待: FAIL（`Failed to resolve import "./spatial-navigation"`）。

- [ ] **Step 3: 実装する**

`src/renderer/lib/spatial-navigation.ts` を作成する。

```ts
export type NavDirection = 'left' | 'right' | 'up' | 'down'

/** The parts of a DOMRect this module needs, as plain data so it can be tested without a DOM. */
export interface NavRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface NavCandidate {
  id: string
  rect: NavRect
}

/**
 * Regions that sit flush against each other still end up a fraction of a pixel
 * apart (or overlapping) once borders and fractional layout sizes are applied,
 * so "is it ahead of me" is asked with a tolerance rather than exactly.
 */
const EDGE_TOLERANCE = 2

/** How much a perpendicular offset counts against an otherwise close candidate. */
const MISALIGNMENT_WEIGHT = 0.25

interface Axis {
  /** Distance from `from` to `rect` along the direction of travel. Negative means behind. */
  gap: (from: NavRect, rect: NavRect) => number
  /** How much the two rects share on the axis perpendicular to travel. */
  overlap: (from: NavRect, rect: NavRect) => number
  /** Distance between the two centres on the axis perpendicular to travel. */
  misalignment: (from: NavRect, rect: NavRect) => number
}

const horizontalOverlap = (from: NavRect, rect: NavRect): number =>
  Math.min(from.bottom, rect.bottom) - Math.max(from.top, rect.top)

const horizontalMisalignment = (from: NavRect, rect: NavRect): number =>
  Math.abs((from.top + from.bottom) / 2 - (rect.top + rect.bottom) / 2)

const verticalOverlap = (from: NavRect, rect: NavRect): number =>
  Math.min(from.right, rect.right) - Math.max(from.left, rect.left)

const verticalMisalignment = (from: NavRect, rect: NavRect): number =>
  Math.abs((from.left + from.right) / 2 - (rect.left + rect.right) / 2)

const AXES: Record<NavDirection, Axis> = {
  left: {
    gap: (from, rect) => from.left - rect.right,
    overlap: horizontalOverlap,
    misalignment: horizontalMisalignment
  },
  right: {
    gap: (from, rect) => rect.left - from.right,
    overlap: horizontalOverlap,
    misalignment: horizontalMisalignment
  },
  up: {
    gap: (from, rect) => from.top - rect.bottom,
    overlap: verticalOverlap,
    misalignment: verticalMisalignment
  },
  down: {
    gap: (from, rect) => rect.top - from.bottom,
    overlap: verticalOverlap,
    misalignment: verticalMisalignment
  }
}

/**
 * The id of the candidate a move in `direction` should land on, or null when
 * there is nothing that way.
 *
 * `from` itself is filtered out by the gap test — its own gap is minus its own
 * width — so callers do not have to exclude it, though they may.
 */
export function findNeighbor(
  from: NavRect,
  candidates: NavCandidate[],
  direction: NavDirection
): string | null {
  const axis = AXES[direction]

  const ahead = candidates.filter(
    (candidate) => axis.gap(from, candidate.rect) >= -EDGE_TOLERANCE
  )
  if (ahead.length === 0) return null

  // Something directly beside the origin beats something merely in the right
  // general direction, however much closer that one is.
  const aligned = ahead.filter((candidate) => axis.overlap(from, candidate.rect) > 0)
  const pool = aligned.length > 0 ? aligned : ahead

  let best: NavCandidate | null = null
  let bestScore = Number.POSITIVE_INFINITY

  for (const candidate of pool) {
    const score =
      Math.max(0, axis.gap(from, candidate.rect)) +
      MISALIGNMENT_WEIGHT * axis.misalignment(from, candidate.rect)

    // Ties resolve by id so the answer does not depend on registration order.
    if (score < bestScore || (score === bestScore && best !== null && candidate.id < best.id)) {
      best = candidate
      bestScore = score
    }
  }

  return best?.id ?? null
}
```

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/lib/spatial-navigation.test.ts`

期待: 10 件すべて PASS。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/lib/spatial-navigation.ts src/renderer/lib/spatial-navigation.test.ts
git commit -m "feat(navigation): 矩形から進行方向の隣を選ぶ純関数を追加"
```

---

## Task 3: 領域レジストリと登録フック

**Files:**
- Create: `src/renderer/lib/focus-regions.ts`
- Create: `src/renderer/hooks/use-focus-region.ts`
- Test: `src/renderer/lib/focus-regions.test.ts`
- Test: `src/renderer/hooks/use-focus-region.test.tsx`

**Interfaces:**
- Consumes: なし
- Produces:
  - `interface FocusRegion { id: string; element: HTMLElement; focus: () => boolean }`
  - `registerFocusRegion(region: FocusRegion): () => void`
  - `listFocusRegions(): FocusRegion[]`
  - `clearFocusRegions(): void`
  - `paneRegionId(paneId: string): string`
  - `ACTIVITY_BAR_REGION_ID` / `SIDEBAR_REGION_ID` / `TERMINAL_DOCK_REGION_ID` / `RIGHT_SIDEBAR_REGION_ID` — すべて `string` 定数
  - `useFocusRegion(id: string, focus: () => boolean): (element: HTMLElement | null) => void`

- [ ] **Step 1: レジストリの失敗するテストを書く**

`src/renderer/lib/focus-regions.test.ts` を作成する。

```ts
import { describe, it, expect, beforeEach } from 'vitest'
import {
  registerFocusRegion,
  listFocusRegions,
  clearFocusRegions,
  paneRegionId
} from './focus-regions'

function stubRegion(id: string): {
  id: string
  element: HTMLElement
  focus: () => boolean
} {
  return { id, element: document.createElement('div'), focus: () => true }
}

beforeEach(() => {
  clearFocusRegions()
})

describe('focus region registry', () => {
  it('lists what has been registered', () => {
    registerFocusRegion(stubRegion('sidebar'))
    registerFocusRegion(stubRegion('terminalDock'))
    expect(listFocusRegions().map((region) => region.id)).toEqual(['sidebar', 'terminalDock'])
  })

  it('drops a region when its unregister function runs', () => {
    const unregister = registerFocusRegion(stubRegion('sidebar'))
    unregister()
    expect(listFocusRegions()).toEqual([])
  })

  it('keeps a re-registered region when the previous unregister runs late', () => {
    const unregisterFirst = registerFocusRegion(stubRegion('sidebar'))
    registerFocusRegion(stubRegion('sidebar'))
    unregisterFirst()
    expect(listFocusRegions().map((region) => region.id)).toEqual(['sidebar'])
  })

  it('builds pane region ids from the pane id', () => {
    expect(paneRegionId('abc')).toBe('pane:abc')
  })
})
```

- [ ] **Step 2: テストが失敗することを確認する**

実行: `bunx vitest run src/renderer/lib/focus-regions.test.ts`

期待: FAIL（`Failed to resolve import "./focus-regions"`）。

- [ ] **Step 3: レジストリを実装する**

`src/renderer/lib/focus-regions.ts` を作成する。

```ts
/**
 * A navigable area of the workspace shell.
 *
 * Registration lives in a module-level map rather than a store because the only
 * thing that reads it is the keystroke handler, which reads it once per press.
 * Putting it in a store would re-render every subscriber each time a pane or
 * sidebar mounted, for no gain.
 */
export interface FocusRegion {
  id: string
  element: HTMLElement
  /** Give this region keyboard focus. Returns false when nothing took it. */
  focus: () => boolean
}

export const ACTIVITY_BAR_REGION_ID = 'activityBar'
export const SIDEBAR_REGION_ID = 'sidebar'
export const TERMINAL_DOCK_REGION_ID = 'terminalDock'
export const RIGHT_SIDEBAR_REGION_ID = 'rightSidebar'

/** Every leaf pane registers separately, so pane-to-pane moves use the same search. */
export function paneRegionId(paneId: string): string {
  return `pane:${paneId}`
}

const regions = new Map<string, FocusRegion>()

export function registerFocusRegion(region: FocusRegion): () => void {
  regions.set(region.id, region)
  return () => {
    // React can mount a replacement before the outgoing ref callback runs, so
    // only remove the entry if it is still the one this call registered.
    if (regions.get(region.id) === region) regions.delete(region.id)
  }
}

export function listFocusRegions(): FocusRegion[] {
  return [...regions.values()]
}

/** Test-only: drop every registration so cases do not leak into each other. */
export function clearFocusRegions(): void {
  regions.clear()
}
```

- [ ] **Step 4: レジストリのテストが通ることを確認する**

実行: `bunx vitest run src/renderer/lib/focus-regions.test.ts`

期待: 4 件すべて PASS。

- [ ] **Step 5: フックの失敗するテストを書く**

`src/renderer/hooks/use-focus-region.test.tsx` を作成する。

```tsx
import { describe, it, expect, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import { listFocusRegions, clearFocusRegions } from '@/lib/focus-regions'
import { useFocusRegion } from './use-focus-region'

function Region({ id, onFocus }: { id: string; onFocus: () => boolean }): React.JSX.Element {
  const ref = useFocusRegion(id, onFocus)
  return <div ref={ref} data-testid={id} />
}

beforeEach(() => {
  clearFocusRegions()
})

describe('useFocusRegion', () => {
  it('registers the element it is attached to', () => {
    const { getByTestId } = render(<Region id="sidebar" onFocus={() => true} />)
    const registered = listFocusRegions()
    expect(registered).toHaveLength(1)
    expect(registered[0].id).toBe('sidebar')
    expect(registered[0].element).toBe(getByTestId('sidebar'))
  })

  it('unregisters when the region unmounts, which is what makes hidden regions skip', () => {
    const { unmount } = render(<Region id="terminalDock" onFocus={() => true} />)
    unmount()
    expect(listFocusRegions()).toEqual([])
  })

  it('calls the latest focus callback rather than the one from first render', () => {
    let called = ''
    const { rerender } = render(<Region id="sidebar" onFocus={() => ((called = 'first'), true)} />)
    rerender(<Region id="sidebar" onFocus={() => ((called = 'second'), true)} />)
    listFocusRegions()[0].focus()
    expect(called).toBe('second')
  })
})
```

- [ ] **Step 6: テストが失敗することを確認する**

実行: `bunx vitest run src/renderer/hooks/use-focus-region.test.tsx`

期待: FAIL（`Failed to resolve import "./use-focus-region"`）。

- [ ] **Step 7: フックを実装する**

`src/renderer/hooks/use-focus-region.ts` を作成する。

```ts
import { useCallback, useRef } from 'react'
import { registerFocusRegion } from '@/lib/focus-regions'

/**
 * Register the element the returned ref is attached to as a navigable region.
 *
 * Registration follows the element, not a mount effect, so a region that
 * unmounts — a collapsed sidebar, a hidden dock — drops out of the candidate
 * list by itself. That is what makes "skip hidden regions" fall out for free
 * instead of needing a visibility snapshot.
 */
export function useFocusRegion(
  id: string,
  focus: () => boolean
): (element: HTMLElement | null) => void {
  // The callback changes identity on every render of most callers. Holding it
  // in a ref keeps the ref callback stable, so the region is not torn down and
  // re-registered on each render.
  const focusRef = useRef(focus)
  focusRef.current = focus

  const unregisterRef = useRef<(() => void) | null>(null)

  return useCallback(
    (element: HTMLElement | null) => {
      unregisterRef.current?.()
      unregisterRef.current = null
      if (!element) return
      unregisterRef.current = registerFocusRegion({
        id,
        element,
        focus: () => focusRef.current()
      })
    },
    [id]
  )
}
```

- [ ] **Step 8: フックのテストが通ることを確認する**

実行: `bunx vitest run src/renderer/hooks/use-focus-region.test.tsx`

期待: 3 件すべて PASS。

- [ ] **Step 9: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/lib/focus-regions.ts src/renderer/lib/focus-regions.test.ts src/renderer/hooks/use-focus-region.ts src/renderer/hooks/use-focus-region.test.tsx
git commit -m "feat(navigation): フォーカス領域のレジストリと登録フックを追加"
```

---

## Task 4: DOM アダプタと着地処理

**Files:**
- Create: `src/renderer/lib/focus-navigation.ts`
- Test: `src/renderer/lib/focus-navigation.test.ts`

**Interfaces:**
- Consumes: `findNeighbor` / `NavDirection` / `NavRect`（Task 2）、`listFocusRegions` / `paneRegionId`（Task 3）
- Produces:
  - `focusFirstTarget(container: HTMLElement): boolean`
  - `moveFocus(direction: NavDirection): boolean`

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/lib/focus-navigation.test.ts` を作成する。jsdom は矩形をすべてゼロで返すため、要素ごとに `getBoundingClientRect` を差し替える。

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { registerFocusRegion, clearFocusRegions } from './focus-regions'
import { moveFocus, focusFirstTarget } from './focus-navigation'

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** A focusable div pinned to a fixed screen box, since jsdom lays nothing out. */
function placeRegion(id: string, box: Box): HTMLElement {
  const element = document.createElement('div')
  element.tabIndex = -1
  element.dataset.regionId = id
  element.getBoundingClientRect = (): DOMRect =>
    ({
      ...box,
      x: box.left,
      y: box.top,
      width: box.right - box.left,
      height: box.bottom - box.top,
      toJSON: () => box
    }) as DOMRect
  document.body.appendChild(element)
  registerFocusRegion({ id, element, focus: () => focusFirstTarget(element) })
  return element
}

beforeEach(() => {
  clearFocusRegions()
  document.body.innerHTML = ''
})

afterEach(() => {
  clearFocusRegions()
  document.body.innerHTML = ''
})

describe('focusFirstTarget', () => {
  it('focuses an inner element marked as the focus target', () => {
    const container = document.createElement('div')
    container.tabIndex = -1
    const input = document.createElement('textarea')
    input.setAttribute('data-focus-target', '')
    container.appendChild(input)
    document.body.appendChild(container)

    expect(focusFirstTarget(container)).toBe(true)
    expect(document.activeElement).toBe(input)
  })

  it('falls back to the container when it holds no target', () => {
    const container = document.createElement('div')
    container.tabIndex = -1
    document.body.appendChild(container)

    expect(focusFirstTarget(container)).toBe(true)
    expect(document.activeElement).toBe(container)
  })

  it('ignores hidden surfaces and focuses the one marked active', () => {
    // A dock with two terminals: the inactive one stays mounted so its PTY and
    // scrollback survive, and it comes first in the DOM.
    const container = document.createElement('div')
    container.tabIndex = -1
    container.innerHTML = `
      <div><textarea class="xterm-helper-textarea" id="hidden"></textarea></div>
      <div data-active-surface><textarea class="xterm-helper-textarea" id="showing"></textarea></div>
    `
    document.body.appendChild(container)

    expect(focusFirstTarget(container)).toBe(true)
    expect((document.activeElement as HTMLElement).id).toBe('showing')
  })
})

describe('moveFocus', () => {
  it('moves right into the neighbouring region', () => {
    const sidebar = placeRegion('sidebar', { left: 0, top: 0, right: 200, bottom: 600 })
    const pane = placeRegion('pane:a', { left: 200, top: 0, right: 900, bottom: 400 })
    sidebar.focus()

    expect(moveFocus('right')).toBe(true)
    expect(document.activeElement).toBe(pane)
  })

  it('moves down from a pane into the dock', () => {
    const pane = placeRegion('pane:a', { left: 200, top: 0, right: 900, bottom: 400 })
    const dock = placeRegion('terminalDock', { left: 200, top: 400, right: 900, bottom: 600 })
    pane.focus()

    expect(moveFocus('down')).toBe(true)
    expect(document.activeElement).toBe(dock)
  })

  it('does nothing when the region in that direction is not registered', () => {
    const pane = placeRegion('pane:a', { left: 200, top: 0, right: 900, bottom: 400 })
    pane.focus()

    expect(moveFocus('down')).toBe(false)
    expect(document.activeElement).toBe(pane)
  })

  it('skips a hidden region and lands on the next one along', () => {
    const activityBar = placeRegion('activityBar', { left: 0, top: 0, right: 44, bottom: 600 })
    const pane = placeRegion('pane:a', { left: 200, top: 0, right: 900, bottom: 400 })
    // The sidebar between them is collapsed, so it never registered.
    pane.focus()

    expect(moveFocus('left')).toBe(true)
    expect(document.activeElement).toBe(activityBar)
  })

  it('returns false when nothing is registered', () => {
    expect(moveFocus('left')).toBe(false)
  })
})
```

- [ ] **Step 2: テストが失敗することを確認する**

実行: `bunx vitest run src/renderer/lib/focus-navigation.test.ts`

期待: FAIL（`Failed to resolve import "./focus-navigation"`）。

- [ ] **Step 3: 実装する**

`src/renderer/lib/focus-navigation.ts` を作成する。

```ts
import { findNeighbor } from './spatial-navigation'
import type { NavDirection, NavRect } from './spatial-navigation'
import { listFocusRegions, paneRegionId } from './focus-regions'
import { useWorkspaceStore } from '@/stores/workspace-store'

function toNavRect(element: HTMLElement): NavRect {
  const rect = element.getBoundingClientRect()
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
}

/**
 * Where focus goes once a region is chosen.
 *
 * The surfaces that own keyboard handling keep the element that actually
 * receives keystrokes buried in their own DOM — Monaco's hidden textarea,
 * xterm's helper textarea. Focusing the wrapper would leave every subsequent
 * key going nowhere, so a region hands focus to the first of these it holds.
 * `data-focus-target` is the explicit opt-in for components that would rather
 * name their own element than be matched by a library-specific selector.
 */
const FOCUS_TARGET_SELECTORS = [
  '[data-focus-target]',
  '.monaco-editor textarea.inputarea',
  '.bn-editor [contenteditable="true"]',
  '.xterm-helper-textarea'
]

export function focusFirstTarget(container: HTMLElement): boolean {
  // Panes and the dock keep every surface mounted while hidden, so a PTY is
  // never torn down and no scrollback is lost. That means the container also
  // holds the editors and terminals of the tabs that are *not* showing, and a
  // plain search would hand focus to whichever happens to come first in the
  // DOM. Narrowing to the surface marked active is what keeps the caret from
  // landing in an invisible terminal.
  const scope = container.querySelector<HTMLElement>('[data-active-surface]') ?? container

  for (const selector of FOCUS_TARGET_SELECTORS) {
    const target = scope.querySelector<HTMLElement>(selector)
    if (target) {
      target.focus()
      return document.activeElement === target
    }
  }
  container.focus()
  return document.activeElement === container
}

/**
 * Move keyboard focus to the region adjacent to the focused one.
 *
 * Rects are read at the moment of the keystroke rather than cached, so a
 * resized sidebar or a freshly split pane needs no invalidation step.
 */
export function moveFocus(direction: NavDirection): boolean {
  const regions = listFocusRegions()
  if (regions.length === 0) return false

  const active = document.activeElement
  const origin =
    (active instanceof Node
      ? regions.find((region) => region.element.contains(active))
      : undefined) ??
    // Focus can sit on nothing at all (document.body after a modal closes).
    // Starting from the active pane matches where the user was last working.
    regions.find(
      (region) => region.id === paneRegionId(useWorkspaceStore.getState().activePaneId)
    )

  if (!origin) return false

  const targetId = findNeighbor(
    toNavRect(origin.element),
    regions
      .filter((region) => region.id !== origin.id)
      .map((region) => ({ id: region.id, rect: toNavRect(region.element) })),
    direction
  )
  if (!targetId) return false

  const target = regions.find((region) => region.id === targetId)
  return target ? target.focus() : false
}
```

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/lib/focus-navigation.test.ts`

期待: 8 件すべて PASS。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/lib/focus-navigation.ts src/renderer/lib/focus-navigation.test.ts
git commit -m "feat(navigation): 領域間フォーカス移動の DOM アダプタを追加"
```

---

## Task 5: 各領域の登録

この時点ではまだショートカットが無いため移動は起きない。成果物は「表示中の領域がレジストリに載ること」。

**Files:**
- Modify: `src/renderer/components/sidebar/ActivityBar.tsx`
- Modify: `src/renderer/components/sidebar/SidebarShell.tsx`
- Modify: `src/renderer/components/sidebar/RightSidebar.tsx`
- Modify: `src/renderer/components/workspace/PaneContent.tsx:151-159`
- Modify: `src/renderer/layouts/WorkspaceLayout.tsx:1053-1068`
- Modify: `src/renderer/components/file-explorer/FileExplorer.tsx:740-745`
- Modify: `src/renderer/components/agent/AgentPanel.tsx:129-130`
- Modify: `src/renderer/components/terminal/KeepAliveConnectedTerminal.tsx:23-25`
- Test: `src/renderer/layouts/WorkspaceLayout.test.tsx`（登録されたことを確認するテストを追加）

**Interfaces:**
- Consumes: `useFocusRegion`（Task 3）、`focusFirstTarget`（Task 4）、領域 ID 定数（Task 3）
- Produces: 実行時に `listFocusRegions()` が返す領域。後続タスクはこれに依存する

- [ ] **Step 1: フォーカス着地点の目印を付ける**

`src/renderer/components/file-explorer/FileExplorer.tsx` のルート要素（740-745 行目付近、`id="file-explorer-panel"` の div）に属性を足す。この要素は既に `tabIndex={0}` と自前のキーハンドラを持つ。

```tsx
		<div
			id="file-explorer-panel"
			ref={containerRef}
			className="relative flex flex-col bg-background text-foreground rounded-xl h-full"
			tabIndex={0}
			data-focus-target
		>
```

`src/renderer/components/agent/AgentPanel.tsx` の入力欄（129-130 行目付近）に同じ属性を足す。

```tsx
        <textarea
          ref={inputRef}
          data-focus-target
```

続けて、表示中のサーフェスに `data-active-surface` を付ける。ペインもドックも非表示のタブをマウントしたまま保持するため（PTY とスクロールバックを失わないための意図的な設計）、この目印が無いと `focusFirstTarget` が DOM 順で最初の＝見えていないエディタやターミナルにフォーカスを渡してしまう。

`src/renderer/components/terminal/KeepAliveConnectedTerminal.tsx` のラッパー div に足す。これはドックとペインの両方が通る唯一の配線点。

```tsx
    <div
      className={cn('w-full h-full', !isVisible && 'absolute inset-0 invisible')}
      {...(isVisible ? { 'data-active-surface': '' } : {})}
    >
```

`src/renderer/components/workspace/PaneContent.tsx` のタブラッパー（203-217 行目）にも足す。**このファイルはタブインデント、ダブルクォート。**

```tsx
						{pane.tabs.map((tab) => {
							const isVisible = activeTab?.id === tab.id;
							return (
								<div
									key={tab.id}
									{...(isVisible ? { "data-active-surface": "" } : {})}
									className={
										isVisible
											? "w-full h-full"
											: "w-full h-full absolute inset-0 invisible"
									}
								>
									<TabSurface tab={tab} isVisible={isVisible} />
								</div>
							);
						})}
```

- [ ] **Step 2: アクティビティバーを登録する**

`src/renderer/components/sidebar/ActivityBar.tsx`。2 スペースインデント、シングルクォート。

import を追加する。

```ts
import { useCallback, useRef } from 'react'
import { useFocusRegion } from '@/hooks/use-focus-region'
import { ACTIVITY_BAR_REGION_ID } from '@/lib/focus-regions'
```

コンポーネント本体の先頭に足す。

```tsx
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
```

`<nav>` に `ref={attachNav}` を付ける。

```tsx
    <nav
      ref={attachNav}
      className="flex flex-col items-center w-11 shrink-0 py-1 gap-0.5"
```

- [ ] **Step 3: 左サイドバーを登録する**

`src/renderer/components/sidebar/SidebarShell.tsx`。

```ts
import { useCallback, useRef } from 'react'
import { useFocusRegion } from '@/hooks/use-focus-region'
import { SIDEBAR_REGION_ID } from '@/lib/focus-regions'
import { focusFirstTarget } from '@/lib/focus-navigation'
```

コンポーネント本体に足す。

```tsx
  const shellRef = useRef<HTMLDivElement | null>(null)

  const registerRegion = useFocusRegion(
    SIDEBAR_REGION_ID,
    useCallback((): boolean => {
      const shell = shellRef.current
      return shell ? focusFirstTarget(shell) : false
    }, [])
  )

  const attachShell = useCallback(
    (element: HTMLDivElement | null): void => {
      shellRef.current = element
      registerRegion(element)
    },
    [registerRegion]
  )
```

外側の div に `ref={attachShell}` を付ける。

```tsx
    <div
      id="sidebar-panel"
      ref={attachShell}
      className="relative flex flex-col flex-shrink-0 h-full mr-2 min-h-0"
```

- [ ] **Step 4: 右サイドバーを登録する**

`src/renderer/components/sidebar/RightSidebar.tsx` に Step 3 と同じ形を適用する。`SIDEBAR_REGION_ID` の代わりに `RIGHT_SIDEBAR_REGION_ID` を使い、`id="right-sidebar-panel"` の div に `ref` を付ける。着地は `focusFirstTarget` が `AgentPanel` の `data-focus-target` を見つけて入力欄に落ちる。

```ts
import { useCallback, useRef } from 'react'
import { useFocusRegion } from '@/hooks/use-focus-region'
import { RIGHT_SIDEBAR_REGION_ID } from '@/lib/focus-regions'
import { focusFirstTarget } from '@/lib/focus-navigation'
```

```tsx
  const panelRef = useRef<HTMLDivElement | null>(null)

  const registerRegion = useFocusRegion(
    RIGHT_SIDEBAR_REGION_ID,
    useCallback((): boolean => {
      const panel = panelRef.current
      return panel ? focusFirstTarget(panel) : false
    }, [])
  )

  const attachPanel = useCallback(
    (element: HTMLDivElement | null): void => {
      panelRef.current = element
      registerRegion(element)
    },
    [registerRegion]
  )
```

- [ ] **Step 5: 各ペインを登録する**

`src/renderer/components/workspace/PaneContent.tsx`。**このファイルはタブインデント、ダブルクォート。**

import を追加する。

```tsx
import { Suspense, lazy, useCallback, useMemo, useRef } from "react";
import { useFocusRegion } from "@/hooks/use-focus-region";
import { paneRegionId } from "@/lib/focus-regions";
import { focusFirstTarget } from "@/lib/focus-navigation";
```

`handleFocus` の定義（123-127 行目）の直後に足す。

```tsx
	const paneRef = useRef<HTMLDivElement | null>(null);

	// Arriving by keyboard has to do what a click does — make this the pane new
	// tabs and splits act on — as well as put the caret somewhere useful.
	const focusPane = useCallback((): boolean => {
		setActivePane(pane.id);
		const element = paneRef.current;
		return element ? focusFirstTarget(element) : false;
	}, [setActivePane, pane.id]);

	const registerRegion = useFocusRegion(paneRegionId(pane.id), focusPane);

	const attachPane = useCallback(
		(element: HTMLDivElement | null): void => {
			paneRef.current = element;
			registerRegion(element);
		},
		[registerRegion],
	);
```

外側の div（151-159 行目）に `ref` と `tabIndex` を足す。`tabIndex={-1}` はフォーカス可能な着地先が中に無いとき（空のペイン、ブラウザタブ）の受け皿。

```tsx
		<div
			ref={attachPane}
			tabIndex={-1}
			className={cn(
				"flex flex-col h-full relative focus:outline-none",
				isActivePane && hasMultiplePanes && !isFullscreenPane && "ring-1 ring-primary/30",
				isFullscreenPane && "ring-1 ring-primary/30 rounded-xl overflow-hidden",
			)}
			onMouseDown={handleFocus}
		>
```

- [ ] **Step 6: ターミナルドックを登録する**

`src/renderer/layouts/WorkspaceLayout.tsx`。**タブインデント、ダブルクォート。**

import を追加する。

```tsx
import { useFocusRegion } from "@/hooks/use-focus-region";
import { TERMINAL_DOCK_REGION_ID } from "@/lib/focus-regions";
import { focusFirstTarget } from "@/lib/focus-navigation";
```

`terminalDockRef` の宣言（165 行目）の直後に足す。ドックの外枠は既にリサイズ用に `terminalDockRef` を使っているので、両方を設定する ref コールバックにまとめる。

```tsx
	const registerTerminalDockRegion = useFocusRegion(
		TERMINAL_DOCK_REGION_ID,
		useCallback((): boolean => {
			const dock = terminalDockRef.current;
			return dock ? focusFirstTarget(dock) : false;
		}, []),
	);

	// The dock element is already held for imperative resizing, so one callback
	// feeds both rather than adding a second wrapper element.
	const attachTerminalDock = useCallback(
		(element: HTMLDivElement | null): void => {
			terminalDockRef.current = element;
			registerTerminalDockRegion(element);
		},
		[registerTerminalDockRegion],
	);
```

`terminalDockRef` の型を書き換える。`useRef<HTMLDivElement>(null)` は読み取り専用の ref を作るため、代入できる形にする。

```tsx
	const terminalDockRef = useRef<HTMLDivElement | null>(null);
```

ドックの div（1054-1058 行目）の `ref` を差し替える。

```tsx
									<div
										ref={attachTerminalDock}
										className="shrink-0 min-h-0 flex flex-col border-t border-border"
										style={{ height: terminalPanelHeight }}
									>
```

- [ ] **Step 7: 登録されたことを確かめるテストを書く**

`src/renderer/layouts/WorkspaceLayout.test.tsx` の末尾に追加する。**このテストファイルは 2 スペースインデント、シングルクォート。**

配線が外れても型検査は通ってしまう（ref を付け忘れるだけ）ため、レンダリング結果として領域が実際に登録されることを確認する。

ファイル冒頭の import に足す。

```ts
import { listFocusRegions, clearFocusRegions } from '@/lib/focus-regions'
```

末尾に足す。既存ヘルパー `renderWithRouter()`（320 行目で定義）を使う。

```tsx
describe('focus region registration', () => {
  beforeEach(() => {
    clearFocusRegions()
  })

  it('registers the activity bar and the active pane', () => {
    renderWithRouter()

    const ids = listFocusRegions().map((region) => region.id)
    expect(ids).toContain('activityBar')
    expect(ids.some((id) => id.startsWith('pane:'))).toBe(true)
  })

  it('does not register the terminal dock while it is hidden', () => {
    renderWithRouter()

    expect(listFocusRegions().map((region) => region.id)).not.toContain('terminalDock')
  })
})
```

`renderWithRouter` の既定状態でターミナルドックが表示される場合は、2 件目のテストをドック非表示に設定してから実行する形に直すこと。既存の `WorkspaceLayout.test.tsx` にドックの表示状態を操作しているテストがあれば、その手順に倣う。

- [ ] **Step 8: テストを実行する**

実行: `bunx vitest run src/renderer/layouts/WorkspaceLayout.test.tsx`

期待: 追加した 2 件を含め全 PASS。`ActivityBar.test.tsx`、`FolderSidebar.test.tsx` にも回帰が無いこと（`bun run test` で確認）。

- [ ] **Step 9: 型と lint を確認してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/layouts/WorkspaceLayout.test.tsx src/renderer/components/sidebar/ActivityBar.tsx src/renderer/components/sidebar/SidebarShell.tsx src/renderer/components/sidebar/RightSidebar.tsx src/renderer/components/workspace/PaneContent.tsx src/renderer/layouts/WorkspaceLayout.tsx src/renderer/components/file-explorer/FileExplorer.tsx src/renderer/components/agent/AgentPanel.tsx src/renderer/components/terminal/KeepAliveConnectedTerminal.tsx
git commit -m "feat(navigation): 各領域をフォーカスレジストリに登録する"
```

---

## Task 6: ショートカットの追加と配線

ここで初めて `⌘⌥H/J/K/L` が実際に動く。

**Files:**
- Modify: `src/renderer/types/settings.ts:317`（`splitPaneDown` の直後）
- Modify: `src/renderer/stores/keyboard-shortcuts-store.ts:234-257`（`SHORTCUT_PRIORITY`）
- Modify: `src/renderer/layouts/WorkspaceLayout.tsx`
- Test: `src/renderer/layouts/WorkspaceLayout.test.tsx`

**Interfaces:**
- Consumes: `moveFocus`（Task 4）、Task 5 で登録された領域
- Produces: ショートカット id `focusRegionLeft` / `focusRegionDown` / `focusRegionUp` / `focusRegionRight`

- [ ] **Step 1: 既定ショートカットを追加する**

`src/renderer/types/settings.ts` の `splitPaneDown` エントリ（312-317 行目）の直後に足す。**このファイルはタブインデント、ダブルクォート。**

既定値の修飾キーの並びは `normalizeKeyEvent` の正規順（`alt → cmd/ctrl → shift`）に合わせて `alt` を先頭に置く。ここを `ctrl+alt+h` と書くと macOS で一致しない。

```ts
	focusRegionLeft: {
		id: "focusRegionLeft",
		label: "Focus Region Left",
		description: "Move focus to the region on the left",
		defaultKey: "alt+ctrl+h",
	},
	focusRegionDown: {
		id: "focusRegionDown",
		label: "Focus Region Down",
		description: "Move focus to the region below",
		defaultKey: "alt+ctrl+j",
	},
	focusRegionUp: {
		id: "focusRegionUp",
		label: "Focus Region Up",
		description: "Move focus to the region above",
		defaultKey: "alt+ctrl+k",
	},
	focusRegionRight: {
		id: "focusRegionRight",
		label: "Focus Region Right",
		description: "Move focus to the region on the right",
		defaultKey: "alt+ctrl+l",
	},
```

- [ ] **Step 2: 解決順に追加する**

`src/renderer/stores/keyboard-shortcuts-store.ts` の `SHORTCUT_PRIORITY`（234-257 行目）の `'splitPaneDown'` の直後に足す。ペイン操作系をひとまとまりに保つため。

```ts
  'splitPaneRight',
  'splitPaneDown',
  'focusRegionLeft',
  'focusRegionDown',
  'focusRegionUp',
  'focusRegionRight',
  'toggleTerminalPanel',
```

- [ ] **Step 3: 失敗するテストを書く**

`src/renderer/layouts/WorkspaceLayout.test.tsx` の末尾に追加する。**注意: このテストファイルは 2 スペースインデント、シングルクォートで、テスト対象の `WorkspaceLayout.tsx` とは整形が異なる。テストファイル側の既存スタイルに合わせること。**

`moveFocus` はここではモックし、「押鍵が正しい方向で届くか」だけを検証する。実際の移動は Task 4 のテストが担う。

ファイル冒頭のモック群（24 行目付近の `const mockAddFolderFromPicker = ...` の並び）の前に足す。

```ts
const { mockMoveFocus } = vi.hoisted(() => ({ mockMoveFocus: vi.fn() }))

vi.mock('@/lib/focus-navigation', () => ({
  moveFocus: mockMoveFocus,
  focusFirstTarget: vi.fn(() => true)
}))
```

`isMac` を読むための import を足す。

```ts
import { isMac } from '@/lib/platform'
```

ファイル末尾に足す。レンダリングは既存ヘルパー `renderWithRouter()`（320 行目で定義、既定で `['/']`）を使う。修飾キーはプラットフォームで変わるため両方で成立する押し方をする。

```tsx
describe('region focus shortcuts', () => {
  beforeEach(() => {
    mockMoveFocus.mockClear()
  })

  it.each([
    ['h', 'left'],
    ['j', 'down'],
    ['k', 'up'],
    ['l', 'right']
  ])('routes alt+%s to moveFocus(%s)', async (key, direction) => {
    renderWithRouter()

    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        key,
        altKey: true,
        ctrlKey: !isMac,
        metaKey: isMac,
        bubbles: true
      })
    )

    await waitFor(() => {
      expect(mockMoveFocus).toHaveBeenCalledWith(direction)
    })
  })
})
```

- [ ] **Step 4: テストが失敗することを確認する**

実行: `bunx vitest run src/renderer/layouts/WorkspaceLayout.test.tsx -t "routes alt"`

期待: FAIL（`mockMoveFocus` が呼ばれない）。

- [ ] **Step 5: ハンドラを配線する**

`src/renderer/layouts/WorkspaceLayout.tsx`。**タブインデント、ダブルクォート。**

import に足す。

```tsx
import { moveFocus } from "@/lib/focus-navigation";
import type { NavDirection } from "@/lib/spatial-navigation";
```

`getShortcutTargetContext` の定義（96 行目）の直前、モジュールスコープに足す。

```tsx
const FOCUS_DIRECTION_BY_SHORTCUT: Record<string, NavDirection> = {
	focusRegionLeft: "left",
	focusRegionDown: "down",
	focusRegionUp: "up",
	focusRegionRight: "right",
};
```

`case "splitPaneRight": case "splitPaneDown": { ... }` ブロック（606-633 行目）の直後に足す。ルートで絞らないのは、設定画面でもアクティビティバー・サイドバー・右サイドバーは存在し、そこを行き来できることに意味があるため。

```tsx
				// Reachable from the terminal too: the passthrough guard lets any
				// registered shortcut through, which is what makes it possible to
				// leave the dock without the mouse.
				case "focusRegionLeft":
				case "focusRegionDown":
				case "focusRegionUp":
				case "focusRegionRight":
					e.preventDefault();
					e.stopPropagation();
					moveFocus(FOCUS_DIRECTION_BY_SHORTCUT[shortcutId]);
					return;
```

- [ ] **Step 6: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/layouts/WorkspaceLayout.test.tsx`

期待: 追加した 4 件を含め全 PASS。

- [ ] **Step 7: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/types/settings.ts src/renderer/stores/keyboard-shortcuts-store.ts src/renderer/layouts/WorkspaceLayout.tsx src/renderer/layouts/WorkspaceLayout.test.tsx
git commit -m "feat(shortcuts): 領域間フォーカス移動のショートカットを追加"
```

- [ ] **Step 8: 実機で確認する**

```bash
bun run dev
```

確認事項:

1. サイドバーを開き、ファイルエクスプローラにフォーカスして `⌘⌥L` → エディタペインに移ること
2. エディタペインから `⌘⌥J` → ターミナルドックに移ること（ドックが表示されている場合）
3. ドックを閉じた状態で `⌘⌥J` → 何も起きないこと
4. **`⌘⌥H` が macOS の「他を隠す」に奪われていないこと。** 奪われていた場合はアプリ設定 > shortcuts で `focusRegionLeft` を別のキーに変更できることを確認したうえで、既定値の変更を別コミットで提案する

---

## Task 7: アクティビティバーの矢印ナビ

**Files:**
- Modify: `src/renderer/components/sidebar/ActivityBar.tsx`
- Test: `src/renderer/components/sidebar/ActivityBar.test.tsx`

**Interfaces:**
- Consumes: Task 5 で追加した `attachNav` と `navRef`
- Produces: なし（コンポーネント内部の挙動）

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/components/sidebar/ActivityBar.test.tsx` の末尾に追加する。既存の `renderActivityBar(overrides)` ヘルパー（26 行目で定義）を使う。**このヘルパーは `{ onSelectView }` だけを返すため、要素は `screen` から取る。** `screen` と `fireEvent` は既にファイル冒頭で import 済み。

ヘルパーの既定は `views` が 2 件、`activeViewId="explorer"`（先頭）。

```tsx
describe('ActivityBar keyboard navigation', () => {
  it('moves focus down the strip with ArrowDown', () => {
    renderActivityBar()
    const nav = screen.getByTestId('activity-bar')
    const buttons = nav.querySelectorAll('button')

    ;(buttons[0] as HTMLButtonElement).focus()
    fireEvent.keyDown(nav, { key: 'ArrowDown' })

    expect(document.activeElement).toBe(buttons[1])
  })

  it('wraps to the last button when ArrowUp is pressed on the first', () => {
    renderActivityBar()
    const nav = screen.getByTestId('activity-bar')
    const buttons = nav.querySelectorAll('button')

    ;(buttons[0] as HTMLButtonElement).focus()
    fireEvent.keyDown(nav, { key: 'ArrowUp' })

    expect(document.activeElement).toBe(buttons[buttons.length - 1])
  })

  it('keeps only the active view in the tab order', () => {
    renderActivityBar()
    const nav = screen.getByTestId('activity-bar')

    expect(nav.querySelectorAll('button[tabindex="0"]')).toHaveLength(1)
  })

  it('still offers one tab stop when the sidebar is collapsed', () => {
    renderActivityBar({ activeViewId: null })
    const nav = screen.getByTestId('activity-bar')

    expect(nav.querySelectorAll('button[tabindex="0"]')).toHaveLength(1)
  })
})
```

- [ ] **Step 2: テストが失敗することを確認する**

実行: `bunx vitest run src/renderer/components/sidebar/ActivityBar.test.tsx -t "keyboard navigation"`

期待: FAIL（ArrowDown でフォーカスが動かない。`tabindex="0"` のボタンが 0 件）。

- [ ] **Step 3: 実装する**

`src/renderer/components/sidebar/ActivityBar.tsx` にキーハンドラを足す。

```tsx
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
```

`<nav>` に `onKeyDown={handleKeyDown}` を足す。

各ボタンに `tabIndex` を足す。選択中のビューがひとつも無いとき（サイドバーが閉じているとき）は先頭を tab 到達点にする。

`views.map` のコールバック内、`isActive` の定義の下に足す。

```tsx
        const isTabStop = activeViewId === null ? index === 0 : isActive
```

`views.map((view) => {` を `views.map((view, index) => {` に変える。ボタンに足す。

```tsx
            tabIndex={isTabStop ? 0 : -1}
```

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/components/sidebar/ActivityBar.test.tsx`

期待: 全 PASS。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/components/sidebar/ActivityBar.tsx src/renderer/components/sidebar/ActivityBar.test.tsx
git commit -m "feat(sidebar): アクティビティバーを矢印キーで操作できるようにする"
```

---

## Task 8: Git 変更ビューの矢印ナビ

**Files:**
- Modify: `src/renderer/components/git/GitChangesView.tsx`
- Create: `src/renderer/components/git/GitChangesView.test.tsx`

**Interfaces:**
- Consumes: `useGitStore` の `files` / `selection`、`useGitActions().select`、`useWorkspaceStore.getState().addDiffTab`
- Produces: なし（コンポーネント内部の挙動）

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/components/git/GitChangesView.test.tsx` を作成する。i18n は `GitDiffPanel.test.tsx` と同じく実物を読み込む。

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import '@/i18n'
import type { GitFileStatus } from '@shared/types/git.types'

const { mockAddDiffTab } = vi.hoisted(() => ({ mockAddDiffTab: vi.fn() }))

vi.mock('@/stores/workspace-store', () => ({
  useWorkspaceStore: { getState: () => ({ addDiffTab: mockAddDiffTab }) }
}))

import { GitChangesView } from './GitChangesView'
import { useGitStore } from '@/stores/git-store'

const files: GitFileStatus[] = [
  { path: 'a.ts', status: 'modified', staged: true },
  { path: 'b.ts', status: 'modified', staged: false },
  { path: 'c.ts', status: 'modified', staged: false }
]

function renderView(): HTMLElement {
  const { getByTestId } = render(<GitChangesView folderPath="/repo" />)
  return getByTestId('git-changes-list')
}

beforeEach(() => {
  vi.clearAllMocks()
  useGitStore.setState({ files, selection: null, pendingPaths: [], committing: false })
})

describe('GitChangesView keyboard navigation', () => {
  it('selects the first file when ArrowDown is pressed with nothing selected', () => {
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(useGitStore.getState().selection).toEqual({ path: 'a.ts', staged: true })
  })

  it('walks from staged into unstaged, matching the rendered order', () => {
    useGitStore.setState({ selection: { path: 'a.ts', staged: true } })
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(useGitStore.getState().selection).toEqual({ path: 'b.ts', staged: false })
  })

  it('wraps around at the end of the list', () => {
    useGitStore.setState({ selection: { path: 'c.ts', staged: false } })
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(useGitStore.getState().selection).toEqual({ path: 'a.ts', staged: true })
  })

  it('previews the diff while arrowing, so the editor follows the selection', () => {
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(mockAddDiffTab).toHaveBeenCalledWith('/repo', 'a.ts', true, { preview: true })
  })

  it('pins the diff with Enter', () => {
    useGitStore.setState({ selection: { path: 'b.ts', staged: false } })
    const list = renderView()
    fireEvent.keyDown(list, { key: 'Enter' })

    expect(mockAddDiffTab).toHaveBeenCalledWith('/repo', 'b.ts', false)
  })

  it('does nothing when there are no changes', () => {
    useGitStore.setState({ files: [] })
    const list = renderView()
    fireEvent.keyDown(list, { key: 'ArrowDown' })

    expect(useGitStore.getState().selection).toBeNull()
  })
})
```

- [ ] **Step 2: テストが失敗することを確認する**

実行: `bunx vitest run src/renderer/components/git/GitChangesView.test.tsx`

期待: FAIL（`git-changes-list` という testid の要素が無い）。

- [ ] **Step 3: 実装する**

`src/renderer/components/git/GitChangesView.tsx`。2 スペースインデント、シングルクォート。

1 行目の React import に `useMemo` を足す。他の import は変更しない。

```ts
import { useCallback, useMemo, useState } from 'react'
```

`handleCommit` の定義（74-80 行目）の直後に足す。

```tsx
  // The order the two sections render in. Arrowing has to walk the list the eye
  // sees, so this mirrors the JSX below rather than the store's raw ordering.
  const orderedFiles = useMemo(() => [...staged, ...unstaged], [staged, unstaged])

  const handleListKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>): void => {
      if (orderedFiles.length === 0) return

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const delta = e.key === 'ArrowDown' ? 1 : -1
        const currentIndex = orderedFiles.findIndex(
          (file) => selection?.path === file.path && selection.staged === file.staged
        )
        const nextIndex =
          currentIndex === -1
            ? 0
            : (currentIndex + delta + orderedFiles.length) % orderedFiles.length
        const next = orderedFiles[nextIndex]

        select({ path: next.path, staged: next.staged })
        // Same as a single click: preview, so arrowing through the list does not
        // leave a trail of pinned tabs.
        useWorkspaceStore
          .getState()
          .addDiffTab(folderPath, next.path, next.staged, { preview: true })
        return
      }

      if (e.key === 'Enter' && selection) {
        e.preventDefault()
        useWorkspaceStore.getState().addDiffTab(folderPath, selection.path, selection.staged)
      }
    },
    [orderedFiles, selection, select, folderPath]
  )
```

ファイル一覧のコンテナ（148 行目）に属性を足す。`data-focus-target` があることで、サイドバーに移動したときコミット欄ではなくこの一覧に着地する。

```tsx
      <div
        className="flex-1 min-h-0 overflow-y-auto focus:outline-none"
        tabIndex={0}
        data-focus-target
        onKeyDown={handleListKeyDown}
        data-testid="git-changes-list"
      >
```

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/components/git/GitChangesView.test.tsx`

期待: 6 件すべて PASS。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/components/git/GitChangesView.tsx src/renderer/components/git/GitChangesView.test.tsx
git commit -m "feat(git): 変更ファイル一覧を矢印キーで操作できるようにする"
```

---

## Task 9: 制約の記録

**Files:**
- Modify: `docs/architecture.md`

**Interfaces:**
- Consumes: なし
- Produces: なし

- [ ] **Step 1: ブラウザペインの制約を追記する**

`docs/architecture.md` のブラウザまたはワークスペースの節に、次の内容を追記する。見出しの階層は周囲に合わせること。

```markdown
### キーボードによる領域間移動とブラウザペイン

ワークスペースの各領域（アクティビティバー、左サイドバー、各ペイン、ターミナルドック、右サイドバー）は
`src/renderer/lib/focus-regions.ts` のレジストリに自己登録し、`⌘⌥H/J/K/L` で相互に移動できる。
隣接関係は `src/renderer/lib/spatial-navigation.ts` が矩形から求める。

ただしブラウザタブは Tauri の子 webview であり、レンダラの DOM の外にある。フォーカスが子 webview に
ある間 keydown はレンダラに届かないため、**ブラウザペインから他の領域へキーボードで移動することはできない**。
ブラウザペインへ入る方向は動作する。出る方向を実現するには Rust 側のグローバルショートカット登録か、
子 webview からレンダラへのキー転送が必要になる。
```

- [ ] **Step 2: コミットする**

```bash
git add docs/architecture.md
git commit -m "docs: 領域間フォーカス移動とブラウザペインの制約を記録する"
```
