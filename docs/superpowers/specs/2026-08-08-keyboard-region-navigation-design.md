# キーボードによる領域間フォーカス移動 設計

作成日: 2026-08-08

## 目的

マウスを使わずに、サイドバー・エディタペイン・ターミナルドックといったワークスペースの各領域間をキーボードだけで行き来できるようにする。

現状、ペインには `workspace-store` の `activePaneId` という「アクティブなペイン」の概念があるが、これを設定する経路は `PaneContent` の `onMouseDown` だけである。サイドバーとターミナルドックにはフォーカスという概念自体が存在しない。したがってキーボードだけでは領域を移動できない。

## 決定事項

| 論点 | 決定 |
| --- | --- |
| 移動モデル | 方向移動（空間ナビゲーション）。上下左右キーで画面上の隣接領域へ移動する |
| 対象領域 | アクティビティバー、左サイドバー、エディタペイン（葉ごと）、ターミナルドック、右サイドバー（エージェント） |
| 非表示領域 | スキップする。表示中の領域だけが移動先になる。表示の切り替えは既存の `⌘B` / `⌘J` が担う |
| 既定キー | `⌘⌥H` / `⌘⌥J` / `⌘⌥K` / `⌘⌥L`（左 / 下 / 上 / 右） |
| 隣接の解決方法 | DOM の矩形（`getBoundingClientRect`）による幾何計算 |
| スコープ | 領域間の移動に加えて、各領域内の矢印キーナビゲーションも整備する |

### 幾何ベースを選んだ理由

領域間の隣接関係を静的なグラフとして持つ案も検討したが、幾何ベースには次の利点がある。

- ペイン↔ペインとペイン↔サイドバーを**単一のアルゴリズム**で解決できる。静的グラフ案では、領域間の解決とペインツリー内の解決で別々の関数が必要になる。
- 領域が非表示になるとレジストリから登録解除されるため、「どの領域が可視か」というスナップショットを別途用意する必要がない。スキップ動作が副産物として成立する。
- ペインの分割構成が変わってもナビゲーションのロジックを変更しなくてよい。

幾何ベースの一般的な弱点である「jsdom では矩形がすべてゼロになりテストできない」という問題は、スコアリングを純関数として切り出し、引数を `DOMRect` ではなく素のオブジェクト `{ left, top, right, bottom }` にすることで回避する。DOM に触れるのはアダプタ一枚だけになる。

## アーキテクチャ

### 空間ナビゲーションの純関数

新規 `src/renderer/lib/spatial-navigation.ts`

```ts
export type NavDirection = 'left' | 'right' | 'up' | 'down'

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

export function findNeighbor(
  from: NavRect,
  candidates: NavCandidate[],
  direction: NavDirection
): string | null
```

解決手順:

1. 進行方向にある候補だけを残す。`left` なら `candidate.right <= from.left + EPSILON` を満たすもの。`EPSILON` は 1px のボーダーや小数の端数を吸収するための小さな許容値。
2. 主軸に垂直な方向の重なり幅を計算する。重なりを持つ候補が一つでもあれば、重なりを持たない候補を捨てる。真横にあるものを優先するための処理である。
3. スコアを `主軸方向の隙間 + 0.25 × 垂直方向の中心のずれ` として計算し、最小の候補を選ぶ。
4. 同点の場合は id の辞書順で決める。描画順やレジストリへの登録順に結果が左右されないようにするため。

この関数は DOM に一切触れない。

### 領域レジストリ

新規 `src/renderer/lib/focus-regions.ts`

```ts
export interface FocusRegion {
  id: string
  element: HTMLElement
  /** 領域にキーボードフォーカスを与える。取れなければ false を返す */
  focus: () => boolean
}

export function registerFocusRegion(region: FocusRegion): () => void
export function listFocusRegions(): FocusRegion[]
```

矩形は押鍵時にその場で読むため、レジストリを Zustand ストアにする必要はない。モジュールレベルの `Map` で保持する。ストアにすると登録・解除のたびに再レンダリングが走るが、その再レンダリングで得られるものが何もない。

新規 `src/renderer/hooks/use-focus-region.ts` が ref コールバックを返し、各領域コンポーネントが自分自身を登録する。アンマウント時に自動的に登録解除されるため、非表示の領域は候補から自然に消える。

登録される id は次の通り。

- `activityBar`
- `sidebar`
- `pane:<paneId>` — 葉ペインごとに一つ。フルスクリーンペイン表示中は一つしか描画されないため、候補も自然に絞られる
- `terminalDock`
- `rightSidebar`

### 移動の入口

新規 `src/renderer/lib/focus-navigation.ts`

```ts
export function moveFocus(direction: NavDirection): boolean
```

処理の流れ:

1. `document.activeElement` を含む登録済み要素を探し、起点の領域を決める。どの領域にも属さない場合（`body` にフォーカスがある場合など）はアクティブペインを起点とする。
2. 登録済みの全領域について `getBoundingClientRect()` を読む。
3. `findNeighbor` に渡して移動先を決める。
4. 移動先の `focus()` を呼ぶ。移動先がない、または移動先が起点と同じ場合は何もせず `false` を返す。

## 各領域の着地点と領域内ナビゲーション

- **アクティビティバー** — roving tabindex 方式にする。コンテナは `tabIndex={-1}`、ボタンは選択中のものだけ `tabIndex={0}`。上下キーでフォーカスを移動し、Enter または Space でビューを選択する。着地点は現在アクティブなビューのボタン。
- **左サイドバー** — 現在表示中のビューに委譲する。`FileExplorer` は既に `tabIndex={0}` とキーハンドラを持つため、そのコンテナに `focus()` するだけでよい。`GitChangesView` には受け皿がないため、`tabIndex={0}` と上下キーによる変更ファイル選択、Enter による差分表示を新規に実装する。
- **エディタペイン** — `setActivePane(paneId)` を呼んだ上で、アクティブなタブの中身にフォーカスする。エディタの場合は Monaco の `editor.focus()`。フォーカスできない種別の場合はペインのコンテナ（`tabIndex={-1}`）に落とす。
- **ターミナルドック** — アクティブな xterm インスタンスに `focus()` する。既存の経路をそのまま使う。
- **右サイドバー** — エージェントの入力欄にフォーカスする。

## 前提となる修正: macOS の修飾キーエイリアス

**この修正を先に入れないと、macOS では新しいショートカットが一切発火しない。**

`matchesShortcut` の macOS 用エイリアス（`keyboard-shortcuts-store.ts`）は、`cmd` と `ctrl` の読み替えを文字列の先頭トークンでしか行っていない。

```ts
const aliased = normalized.startsWith('cmd+')
  ? 'ctrl+' + normalized.slice(4)
  : normalized.startsWith('ctrl+')
    ? 'cmd+' + normalized.slice(5)
    : normalized
```

一方 `normalizeKeyEvent` が出力する修飾キーの正規順は `alt → cmd/ctrl → shift` である。したがって `⌘⌥H` は `alt+cmd+h` に正規化され、`alt+` で始まるためエイリアスが適用されない。設定値が `ctrl+alt+h` でも `alt+ctrl+h` でも一致しない。

実測で確認済みの挙動（macOS 相当の環境）:

| 入力 | 設定値 | 結果 |
| --- | --- | --- |
| `⌘⌥H` | `ctrl+alt+h` | 一致しない |
| `⌘⌥H` | `alt+ctrl+h` | 一致しない |
| `⌘K` | `ctrl+k` | 一致する |

既定ショートカットに `alt` を含むものが現状ひとつも無いため、この不具合はこれまで表面化していなかった。

修正は、先頭固定の読み替えをやめてトークン単位の入れ替えにする。

```ts
function swapMacModifier(normalized: string): string {
  return normalized
    .split('+')
    .map((part) => (part === 'cmd' ? 'ctrl' : part === 'ctrl' ? 'cmd' : part))
    .join('+')
}
```

トークン分割は安全である。`normalizeKeyEvent` は `+` を `=` に正規化するため、キー本体が `+` になることはない。修飾キーのみが押された場合はキー本体を追加せずに早期リターンするため、`ctrl` や `cmd` がキー本体として現れることもない。

この修正の影響範囲は既定値の経路のみである。ユーザーが設定 UI で記録したキーは `normalizeKeyEvent` の出力がそのまま保存されるため（macOS なら `alt+cmd+h`）、エイリアスを経由せず直接一致する。

## ショートカットの配線

`src/renderer/types/settings.ts` の `DEFAULT_KEYBOARD_SHORTCUTS` に 4 件追加する。既定値は `normalizeKeyEvent` の正規順に合わせ、`alt` を先頭に置く。

| id | 既定キー | 説明 |
| --- | --- | --- |
| `focusRegionLeft` | `alt+ctrl+h` | 左隣の領域にフォーカスを移す |
| `focusRegionDown` | `alt+ctrl+j` | 下隣の領域にフォーカスを移す |
| `focusRegionUp` | `alt+ctrl+k` | 上隣の領域にフォーカスを移す |
| `focusRegionRight` | `alt+ctrl+l` | 右隣の領域にフォーカスを移す |

`keyboard-shortcuts-store.ts` の `SHORTCUT_PRIORITY` には `splitPaneDown` の直後に挿入する。ペイン操作系をひとまとまりに保つため。

`WorkspaceLayout.tsx` の `handleKeyDown` の switch に 1 ケースを追加し、`e.preventDefault()` と `e.stopPropagation()` の後に `moveFocus()` を呼ぶ。

ターミナルにフォーカスがある状態からの発火は、既存の `peekShortcut` によるパススルー判定がそのまま機能するため追加の作業は不要である。

## 既知の制約

**ブラウザペインからは他の領域へ移動できない。**

ブラウザタブは Tauri の子 webview として実装されており（`use-browser-webview.ts` の `browserTabCreate`）、レンダラの DOM の外に浮いている。フォーカスが子 webview にある間、keydown イベントはレンダラに届かない。

ブラウザペイン**へ入る**方向の移動は正常に動作する。**出る**方向を実現するには、Rust 側のグローバルショートカット登録か、子 webview からレンダラへのキー転送が必要になる。今回の範囲外とし、制約として記録する。

**`⌘⌥H` は macOS のシステムショートカット「他を隠す」と衝突する可能性がある。**

ネイティブのタイトルバーは廃止済みのため届く可能性もある。まず `hjkl` のまま実装し、実機で検証する。奪われていた場合はその時点で左方向のキーを差し替える。

## テスト

- `keyboard-shortcuts-store.test.ts` に回帰テストを追加 — macOS 環境で `⌘⌥H` が `alt+ctrl+h` に一致すること。既存の `⌘K` → `ctrl+k` が壊れていないこと。Windows / Linux では `alt+ctrl+h` が厳密一致のままであること。
- `spatial-navigation.test.ts` — 矩形リテラルのみを使った純関数のテスト。重なりのある候補が優先されること、隙間が近い候補が選ばれること、同点が id で決まること、候補がゼロなら `null` を返すこと。
- `focus-regions.test.ts` — 登録と解除。アンマウントされた領域が候補から消えること。
- `focus-navigation.test.tsx` — `getBoundingClientRect` をスタブし、`⌘⌥L` でサイドバーからペインへ `document.activeElement` が移ることを検証する。ターミナルドックが非表示のとき `⌘⌥J` が何も起こさないことも検証する。
- `ActivityBar.test.tsx` — 上下キーでのフォーカス移動と Enter でのビュー選択。
- `GitChangesView` のテスト — 上下キーでの変更ファイル選択と Enter での差分表示。
