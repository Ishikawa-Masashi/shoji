# エクスプローラーと検索の分離 設計

## 目的

ファイル検索を、エクスプローラーから独立したサイドバービューに切り出す。

現在、検索はエクスプローラーの内部に同居している。検索欄はツリーの上に常駐し、検索結果はツリーと同じコンポーネントが条件分岐で出し分け、検索の状態はツリーと同じ Zustand ストアに置かれている。結果として `FileExplorer.tsx` は 1202 行、`file-explorer-store.ts` は 715 行（うち 136 行が検索）まで膨らんでいる。

実際に共有されているのは `rootPath` ひとつだけで、二つの関心事は結合していない。同居のコストは既に現れている。h/j/k/l のキーボード移動を追加した際、「今ツリーが描画されているか」を判定する `isTreeVisible` ゲートが必要になった。一つのコンポーネントが排他的な二つのビューを出し分けているためである。

## スコープ

対象:

- 検索をサイドバーの第 3 ビューとして独立させる（UI とコードの両方）
- 検索の状態を専用ストアへ移す
- エクスプローラーから検索欄と検索結果の描画を削除する

対象外:

- 検索結果内のキーボード移動（別 spec で扱う）
- 検索そのものの機能追加・変更。デバウンス間隔、結果の切り詰め、タブの自動選択など、現在の振る舞いはすべて維持する
- エクスプローラーへのファイル名フィルタの新設

## ビュー登録

`sidebar-views.tsx` の `SIDEBAR_VIEWS` に 3 つ目のエントリを追加する。

```tsx
{
  id: 'search',
  shortcutId: 'toggleSearch',
  title: 'Search',
  icon: Search,
  width: { min: 260, max: 720, default: 320, storageKey: 'shoji:file-search-width' },
  render: (folder) => <FileSearch folderPath={folder.path} />
}
```

`types/settings.ts` に 2 箇所:

- `SidebarViewId` に `"search"` を追加
- `DEFAULT_KEYBOARD_SHORTCUTS` に `toggleSearch` を追加。既定キーは `ctrl+shift+f`（既存のどのショートカットとも衝突しないことを確認済み）

`keyboard-shortcuts-store.ts` の `SHORTCUT_PRIORITY` に `toggleSearch` を追加する。既存のビュー切替ショートカットが 3 つとも載っているため、それに揃える。

`WorkspaceLayout.tsx` は変更しない。ショートカット id から `SIDEBAR_VIEWS` を引いてビューを切り替える汎用処理が既にあり、新しいビューはそこを自動的に通る。

## ストアの分割

`src/renderer/stores/file-search-store.ts` を新設し、`file-explorer-store.ts` から検索を移す。

移す状態:

`searchQuery` / `searchResults` / `searchFileNameMatches` / `searchLoading` / `searchError` / `searchTruncated` / `searchScannedFiles` / `searchFailedFiles` / `searchRequestId` / `searchLastCompletedQuery`

移すアクション: `setSearchQuery` / `searchInRoot` / `resetSearch`、およびモジュールレベルの `ensureSearchStreamSubscription`（ストリーム購読を一度だけ張るためのフラグを含む）。

`searchInRoot` の署名が変わる。現在は `rootPath` を `get()` から読んでいるが、検索ストアは `rootPath` を持たないため引数で受ける。

```ts
searchInRoot: (rootPath: string, query: string) => Promise<void>
```

これに伴い、`rootPath` が無いときのエラー分岐（現行の `'No folder selected'`）は不要になる。呼び出し側は常にフォルダのパスを持っている。

リクエスト ID はストアが `searchRequestId + 1` で自ら採番する。呼び出し側から渡さないのは、サイドバーがビューを 1 つずつしか描画せず `FileSearch` が切り替えのたびに unmount / mount されるため。コンポーネントの ref にカウンタを置くと mount ごとに 0 へ戻り、前のマウントで走っていたストリームと ID が衝突しうる。

同じ理由から、検索ストアは結果がどのフォルダのものかを `searchFolderPath` として保持する。`FileSearch` は mount 時にこれと `folderPath` を比べ、違うときだけリセットする。無条件にリセットすると、ビューを行き来するたびに結果が消える。

加えて、現在 `FileExplorer.tsx` のローカル state になっている 2 つも検索ストアへ移す。

- `searchResultTab: 'content' | 'files'`
- `expandedSearchResultPaths: Set<string>`

サイドバーは一度に一つのビューしか描画しないため、検索ビューから離れると `FileSearch` は unmount される。これらがコンポーネントローカルのままだと、ビューを行き来するたびに選択中のタブと展開状態が失われる。

`file-explorer-store.ts` 側では、`setRootPath` の中にある検索状態のリセット（10 フィールド分）を削除する。

## コンポーネントの分割

`src/renderer/components/file-search/FileSearch.tsx` を新設する。`FileExplorer.tsx` から移すもの:

- 検索欄（入力とクリアボタン）
- 検索実行のデバウンス effect（クエリ長に応じて 90ms / 180ms を使い分ける現行ロジックのまま）
- タブの自動選択 effect（結果が片側にしか無いとき、ユーザーが明示選択していなければ自動で切り替える挙動）
- 結果リストの JSX 一式。ステータス表示、切り詰め・スキップの警告、Content / Files のタブ、各リスト、"Show N more" の展開
- `handleSearchMatchClick` / `getFileLabel` / `renderHighlightedLine`

`FileExplorer.tsx` から消えるもの: 上記すべてと、`isSearchActive` / `isTreeVisible` を構成していた検索由来の項。ツリーの表示条件は `Boolean(rootPath && rootEntries && !rootLoadError)` だけになる。

h/j/k/l のキーハンドラは残る。ゲートに使う `isTreeVisible` が縮むだけで、キーの振る舞いは変わらない。

## rootPath の受け渡し

`FileSearch` は `folderPath` を props で受け取る。`GitSidebar` が既に同じ形（`<GitSidebar folderPath={folder.path} />`）を取っており、`sidebar-views.tsx` の `render` は元から `folder` を渡せる。

**`FileSearch` および `file-search-store.ts` は `file-explorer-store` を import しない。** これが分離できたかどうかの判定基準になる。

現在 `FileExplorer.tsx` にあるフォルダ切替時のリセット effect は `FileSearch` へ移り、`folderPath` の変化を監視する形になる。フォルダを切り替えると検索結果が消える現在の挙動は維持される。

## エラーとエッジケース

- **検索中にビューを切り替えた**: ストリームの購読はモジュールレベルで維持され、`searchRequestId` の照合で古い結果は破棄される。unmount しても進行中の検索は中断されず、戻ったときに完了済みの結果が見える
- **フォルダを切り替えた**: `folderPath` の変化でリセットされ、進行中の検索は `resetSearch` が `searchContentStreamCancel` を送る（現行と同じ）
- **永続化された `sidebarView` が古いビルドの値だった**: `use-sidebar-view.ts` が `?? SIDEBAR_VIEWS[0]` でフォールバックする既存の仕組みが吸収する
- **フォルダが選択されていない**: `sidebar-views.tsx` の `hasFolderPath` ガードにより、パスを持つフォルダが無い間はビュー自体が描画されない

## テスト

`FileSearch.test.tsx`（新規）— `FileExplorer.test.tsx` にある検索関連の 10 件を移し、モック先を `@/stores/file-search-store` に差し替える。

- 短いクエリのヘルパー表示
- 検索タブと内容結果のグループ表示
- ファイル名結果からファイルを開く
- 内容マッチを該当行で開く
- 空の結果と劣化状態の表示
- ローディングとエラーの表示
- ローディング中もタブが操作できること
- 部分エラーと結果の同時表示
- マッチが 3 件のときは展開操作を出さないこと
- 4 件目以降は "Show N more" で展開できること

1 件目（現行の `renders the refreshed search helper state for short queries while keeping the tree visible`）は、"Keep typing to start searching" の表示を検証する部分だけを移す。同じテストが末尾で行っているツリーの同時表示の検証（`getAllByTestId('tree-node')`）は、検索ビューにツリーが無いため落とす。

`FileSearch.test.tsx` に追加する 1 件:

- `folderPath` が変わると検索状態がリセットされること

`file-search-store.test.ts`（新規）:

- `searchInRoot` が渡された `rootPath` に対してストリームを開始すること
- クエリが 2 文字未満のとき検索を実行せず、進行中のストリームをキャンセルすること
- 古い `searchRequestId` のストリームイベントを破棄すること
- `resetSearch` が状態を初期値へ戻すこと

`FileExplorer.test.tsx`（既存を縮小）— 残すのはツリー描画、ルートエラーと再試行、フォーカス領域、h/j/k/l。ただし h/j/k/l の「検索結果表示中は `j` が効かない」1 件は削除する。検索欄が存在しなくなり、その状態を作れないため。

`file-explorer-store.test.ts` — 変更なし。検索専用のテストは元から無く、`setRootPath` のテストも検索フィールドを検証していないため、リセット処理の削除で壊れるテストはない。

## ユーザーから見える変化

- エクスプローラー上部の検索欄が無くなる
- アクティビティバーに検索アイコンが増え、`Ctrl+Shift+F` で開く
- ツリーを見ながら検索することはできなくなる
- 検索結果、選択中のタブ、展開状態は、ビューを行き来しても保持される（現在は失われる）
- フォルダを切り替えると検索結果が消える（現在と同じ）
