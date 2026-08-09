# エクスプローラーの h/j/k/l ナビゲーション 設計

## 目的

ファイルエクスプローラーのツリーを、マウスに触れずに h/j/k/l で辿れるようにする。

現状、エクスプローラーには一切のキーボード移動がない。矢印キーも効かず、選択はクリックでしか動かせない。`⌥H/J/K/L` は既に領域間のフォーカス移動に割り当てられているため、エクスプローラー内部の移動は修飾キーなしの素の h/j/k/l が担う。

## スコープ

対象:

- ファイルツリー表示中の h/j/k/l による移動・開閉・ファイルオープン

対象外:

- 検索結果リスト内のキーボード移動（ツリーとは別構造のため別件）
- 矢印キーへの同一機能の割り当て
- Enter / o などの追加バインド
- カーソルと選択を分離した状態モデル（Shift+j の範囲拡張など）

## キーバインド

いずれも修飾キーなしで、エクスプローラー内にフォーカスがあり、かつツリーが表示されている場合にのみ発火する。

| キー | 振る舞い |
| --- | --- |
| `j` | 可視行を 1 行下へ。末尾では止まる（ラップしない） |
| `k` | 可視行を 1 行上へ。先頭では止まる（ラップしない） |
| `h` | 展開中のディレクトリなら閉じる。それ以外は親ディレクトリへ移動する |
| `l` | 閉じたディレクトリなら展開する。展開済みディレクトリなら最初の子へ移動する。ファイルならプレビューで開く |

補足:

- `l` がディレクトリに対して「展開」と「最初の子へ移動」の二段階に分かれるのは NERDTree と同じ挙動。展開は非同期のため、一度の押下で展開の完了を待ってから子へ移動することはしない。
- 親がルートディレクトリの場合、ルートは行として描画されないため `h` は何もしない。
- 選択が 1 つも無い状態では、`j` が先頭行、`k` が末尾行を選ぶ。

## カーソルのモデル

j/k で動く「カーソル」は、既存の単一選択そのものとする。専用の状態は追加しない。

`selectPath` を呼ぶだけなので、ハイライトの見た目も既存のまま。複数選択中に `j` を押すと選択は 1 つに戻る。

## 構成

### `src/renderer/lib/file-tree-navigation.ts`（新規）

ストアにも DOM にも触れない純関数だけを置く。ツリーの走査は本質的に純粋な計算であり、ここに閉じることで jsdom を介さずに直接テストできる。

```ts
export interface VisibleTreeRow {
  path: string
  type: 'file' | 'directory'
  parentPath: string
}

export function collectVisibleRows(
  rootPath: string | null,
  directoryContents: Map<string, DirectoryEntry[]>,
  expandedDirs: Set<string>
): VisibleTreeRow[]

export function resolveVerticalTarget(
  rows: VisibleTreeRow[],
  currentPath: string | null,
  direction: 'down' | 'up'
): string | null

export type HorizontalAction =
  | { kind: 'collapse'; path: string }
  | { kind: 'expand'; path: string }
  | { kind: 'move'; path: string }
  | { kind: 'open'; path: string }
  | { kind: 'none' }

export function resolveHorizontalTarget(
  rows: VisibleTreeRow[],
  expandedDirs: Set<string>,
  currentPath: string | null,
  direction: 'left' | 'right'
): HorizontalAction
```

`collectVisibleRows` はルート自体を含めない。エクスプローラーはルート直下の要素を深さ 0 として描画しており、ルートに対応する行が存在しないため。

`resolveHorizontalTarget` はストアを操作せず、「呼び出し側が何をすべきか」を値として返す。判定ロジックだけを副作用なしにテストできる。

### `src/renderer/stores/file-explorer-store.ts`（変更）

`selectPathRange` と `selectAll` は、それぞれローカル関数 `collectPaths` として同じ可視パス列挙を実装している。両方を `collectVisibleRows` に置き換える。振る舞いは変えない。

### `src/renderer/components/file-explorer/FileExplorer.tsx`（変更）

既存の `handleKeyDown` に h/j/k/l の分岐を追加する。この 4 キーに限り、既存ショートカットより厳しい発火条件を課す。

- `containerRef.current.contains(document.activeElement)` が真であること。既存ショートカットが持つ「フォーカスが `document.body`（＝どこにもない）でも発火する」フォールバックは使わない
- 修飾キーが 1 つも押されていないこと。`⌥H/J/K/L` の領域間移動と衝突させないため
- 検索が有効でないこと。検索結果表示中はツリーが描画されていない

既存の入力欄ガード（`HTMLInputElement` / `HTMLTextAreaElement` 上では処理しない）はそのまま適用される。検索ボックスへの入力が奪われることはない。

既存の `Ctrl+A` / `Ctrl+C` / `Ctrl+X` / `Ctrl+V` / `F2` / `Delete` / `Escape` の発火条件と振る舞いは変更しない。

### `src/renderer/components/file-explorer/FileTreeNode.tsx`（変更）

行のルート要素に `data-tree-path={entry.path}` を追加する。

カーソル移動後、エクスプローラーのコンテナからこの属性で該当行を引き、`scrollIntoView({ block: 'nearest' })` を呼んでスクロールを追従させる。新しい state も ref のレジストリも増やさずに済み、この属性はテストからの行参照にも使える。

## エラーとエッジケース

- **選択中のパスがツリーから消えた**（削除・リフレッシュ後など）: 行が見つからないため、`j` は先頭行、`k` は末尾行を選ぶ。`h` / `l` は何もしない
- **展開中に連続で `l` を押した**: `toggleDirectory` の `loadingDirs` ガードにより二重の読み込みは起きない
- **ツリーが空**: すべてのキーが何もしない
- **ディレクトリを `l` で展開したが中身が空**: 移動先がないため何もしない

## テスト

`file-tree-navigation.test.ts`（新規）:

- 可視行の列挙順（ネスト、折りたたみ済みディレクトリの子を含めないこと）
- `j` / `k` の端でのクランプ
- 選択なし・行方不明パスからの `j` / `k`
- `h` の閉じる / 親へ移動 / 親がルートのとき何もしない
- `l` の展開 / 最初の子へ移動 / ファイルを開く / 空ディレクトリ
- ルートが `null` のとき空配列を返すこと

`FileExplorer.test.tsx`（既存に追記）:

- エクスプローラーにフォーカスがある状態で `j` を押すと選択が次の行へ移る
- フォーカスがエクスプローラー外にあるとき `j` は何もしない
- 検索が有効なとき `j` は何もしない
- `⌥j` は選択を動かさない（領域間移動に委ねる）
- ファイル上で `l` を押すとエディタで開かれる

`file-explorer-store.test.ts`（既存）:

- 範囲選択・全選択の既存テストが、共通関数への置き換え後も通ること
