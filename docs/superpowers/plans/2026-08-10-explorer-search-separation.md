# エクスプローラーと検索の分離 実装プラン

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ファイル検索をエクスプローラーから切り離し、サイドバーの独立したビューにする。

**Architecture:** 検索の状態を専用ストアへ移し、`rootPath` はストアに持たせず props で受ける。これにより検索側からエクスプローラーへの依存が完全に消える。新しいビューを先に作って動く状態にしてから、最後にエクスプローラー側の検索を削除する。

**Tech Stack:** TypeScript (strict), React 18, Zustand, Vitest + jsdom + Testing Library

## Global Constraints

- パッケージマネージャは bun。このプランで依存の追加はない
- インデントはファイルごとに既存へ合わせる。`src/renderer/stores/`・`src/renderer/hooks/`・`src/renderer/sidebar-views.tsx` は 2 スペース + シングルクォート + セミコロンなし。`src/renderer/components/file-explorer/FileExplorer.tsx` と `src/renderer/types/settings.ts` は **タブ + ダブルクォート + セミコロンあり**
- 新規作成する `src/renderer/stores/file-search-store.ts` と `src/renderer/components/file-search/FileSearch.tsx` は、移植元ではなく**配置先ディレクトリの流儀**に合わせる。ストアは 2 スペース + シングルクォート + セミコロンなし。`FileSearch.tsx` は移植元 `FileExplorer.tsx` と同じタブ + ダブルクォート + セミコロンあり
- `@/` エイリアスを使う（このディレクトリ群の既存コードに合わせる）
- コメントは非自明な WHY のみ。WHAT は書かない
- `@ts-ignore` / `eslint-disable` / 空の `catch` によるエラー抑制は禁止
- コミットメッセージは日本語のコンベンショナルコミット
- 各タスクの最後に `bun run lint && bun run typecheck && bun run test` を通す
- **既存の検索機能の振る舞いは一切変えない。** デバウンス間隔、結果の切り詰め、タブの自動選択、ストリームのキャンセル条件はすべて現行のまま移す

## ベースライン

`dev` ブランチの `bun run test` は `Tests 1487 passed | 5 skipped` で終了コード 0。

## タスクの順序について

Task 1〜3 は追加だけで、既存の動作を壊さない。Task 3 が終わった時点で検索ビューが使えるようになるが、エクスプローラー上部の検索欄もまだ残っている（一時的に検索の入口が 2 つある状態）。Task 4 で古い方を削除する。この順序により、各タスクの終了時点で常にアプリが動く。

## ファイル構成

- **Create** `src/renderer/stores/file-search-store.ts` — 検索の状態とアクション。`rootPath` は持たない
- **Create** `src/renderer/stores/file-search-store.test.ts`
- **Create** `src/renderer/components/file-search/FileSearch.tsx` — 検索欄と結果リスト
- **Create** `src/renderer/components/file-search/FileSearch.test.tsx`
- **Modify** `src/renderer/sidebar-views.tsx` — 検索ビューを登録
- **Modify** `src/renderer/types/settings.ts` — `SidebarViewId` と `toggleSearch` ショートカット
- **Modify** `src/renderer/stores/keyboard-shortcuts-store.ts` — `SHORTCUT_PRIORITY`
- **Modify** `src/renderer/components/file-explorer/FileExplorer.tsx` — 検索を削除
- **Modify** `src/renderer/components/file-explorer/FileExplorer.test.tsx` — 検索テストを削除
- **Modify** `src/renderer/stores/file-explorer-store.ts` — 検索を削除

---

### Task 1: 検索ストアを新設する

**Files:**
- Create: `src/renderer/stores/file-search-store.ts`
- Test: `src/renderer/stores/file-search-store.test.ts`

**Interfaces:**
- Consumes: `FileSearchResult` (`@shared/types/filesystem.types`)、`filesystemApi` (`@/lib/api`)
- Produces:
  - `useFileSearchStore` — Zustand ストア
  - `useFileSearch()` — 状態のセレクタフック
  - `useFileSearchActions()` — アクションのセレクタフック
  - `searchInRoot(rootPath: string, query: string, requestId: number): Promise<void>`
  - `setSearchQuery(query: string): void`
  - `resetSearch(): void`
  - `setSearchResultTab(tab: 'content' | 'files'): void`
  - `toggleExpandedSearchResult(filePath: string): void`
  - `clearExpandedSearchResults(): void`

移植元は `src/renderer/stores/file-explorer-store.ts` の以下の箇所。**この Task では移植元を変更しない**（Task 4 で削除する）。

- 91-127 行 — `streamSubscribed` フラグと `ensureSearchStreamSubscription`
- 493-632 行 — `setSearchQuery` / `searchInRoot` / `resetSearch`
- 状態の初期値は 139-148 行

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/stores/file-search-store.test.ts` を新規作成する。2 スペース、シングルクォート、セミコロンなし。

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockApi } = vi.hoisted(() => ({
  mockApi: {
    filesystem: {
      searchContentStreamStart: vi.fn(),
      searchContentStreamCancel: vi.fn(),
      searchFileNames: vi.fn(),
      onSearchContentBatch: vi.fn(),
      onSearchContentDone: vi.fn()
    }
  }
}))

vi.mock('@/lib/api', () => ({
  filesystemApi: mockApi.filesystem
}))

import { useFileSearchStore } from './file-search-store'

beforeEach(() => {
  mockApi.filesystem.searchContentStreamStart.mockReset().mockResolvedValue({ success: true })
  mockApi.filesystem.searchContentStreamCancel.mockReset().mockResolvedValue({ success: true })
  mockApi.filesystem.searchFileNames
    .mockReset()
    .mockResolvedValue({ success: true, data: { files: [] } })

  useFileSearchStore.setState({
    searchQuery: '',
    searchResults: [],
    searchFileNameMatches: [],
    searchLoading: false,
    searchError: null,
    searchTruncated: false,
    searchScannedFiles: 0,
    searchFailedFiles: 0,
    searchRequestId: 0,
    searchLastCompletedQuery: '',
    searchResultTab: 'content',
    expandedSearchResultPaths: new Set<string>()
  })
})

describe('file-search-store', () => {
  it('starts a content stream for the folder it is given', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle', 1)

    expect(mockApi.filesystem.searchContentStreamStart).toHaveBeenCalledWith(
      'search-1',
      '/folder',
      'needle'
    )
    expect(useFileSearchStore.getState().searchRequestId).toBe(1)
  })

  it('does not search for a query shorter than two characters', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'a', 2)

    expect(mockApi.filesystem.searchContentStreamStart).not.toHaveBeenCalled()
    expect(useFileSearchStore.getState().searchLoading).toBe(false)
    expect(useFileSearchStore.getState().searchResults).toEqual([])
  })

  it('cancels an in-flight stream when the query becomes too short', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle', 1)

    await useFileSearchStore.getState().searchInRoot('/folder', 'a', 2)

    expect(mockApi.filesystem.searchContentStreamCancel).toHaveBeenCalledWith('search-1')
  })

  it('reports a failed stream start as a search error', async () => {
    mockApi.filesystem.searchContentStreamStart.mockResolvedValue({
      success: false,
      error: 'ripgrep unavailable'
    })

    await useFileSearchStore.getState().searchInRoot('/folder', 'needle', 1)

    expect(useFileSearchStore.getState().searchError).toBe('ripgrep unavailable')
    expect(useFileSearchStore.getState().searchLoading).toBe(false)
  })

  it('resets every field and cancels the active stream', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle', 1)
    useFileSearchStore.setState({ searchResultTab: 'files' })

    useFileSearchStore.getState().resetSearch()

    expect(mockApi.filesystem.searchContentStreamCancel).toHaveBeenCalledWith('search-1')
    const state = useFileSearchStore.getState()
    expect(state.searchQuery).toBe('')
    expect(state.searchResults).toEqual([])
    expect(state.searchRequestId).toBe(0)
    expect(state.searchLastCompletedQuery).toBe('')
    expect(state.searchResultTab).toBe('content')
    expect(state.expandedSearchResultPaths.size).toBe(0)
  })

  it('toggles a file open and closed in the expanded set', () => {
    useFileSearchStore.getState().toggleExpandedSearchResult('/folder/a.ts')
    expect(useFileSearchStore.getState().expandedSearchResultPaths.has('/folder/a.ts')).toBe(true)

    useFileSearchStore.getState().toggleExpandedSearchResult('/folder/a.ts')
    expect(useFileSearchStore.getState().expandedSearchResultPaths.has('/folder/a.ts')).toBe(false)
  })

  it('drops stream events belonging to a superseded search', async () => {
    await useFileSearchStore.getState().searchInRoot('/folder', 'needle', 1)

    // The subscription is registered on the first search and captured here so
    // the test can deliver an event the way the native side would.
    const [onBatch] = mockApi.filesystem.onSearchContentBatch.mock.calls[0] as [
      (event: {
        searchId: string
        results: Array<{ filePath: string; matches: Array<{ lineNumber: number; lineText: string }> }>
        truncated: boolean
      }) => void
    ]

    onBatch({
      searchId: 'search-0',
      results: [{ filePath: '/folder/stale.ts', matches: [{ lineNumber: 1, lineText: 'stale' }] }],
      truncated: false
    })

    expect(useFileSearchStore.getState().searchResults).toEqual([])

    onBatch({
      searchId: 'search-1',
      results: [{ filePath: '/folder/fresh.ts', matches: [{ lineNumber: 2, lineText: 'fresh' }] }],
      truncated: false
    })

    expect(useFileSearchStore.getState().searchResults).toHaveLength(1)
  })
})
```

**注意:** `ensureSearchStreamSubscription` はモジュールレベルの `streamSubscribed` フラグで一度きりしか購読しない。上のテストは最初の `searchInRoot` で購読が張られることに依存しているため、このテストファイル内で**最初に実行されるテストより後**に置いても問題ないが、`mock.calls[0]` を読むので `onSearchContentBatch` のモックを `beforeEach` で `mockReset()` してはいけない。上の `beforeEach` は `onSearchContentBatch` をリセットしていない。この状態を保つこと。

- [ ] **Step 2: 失敗を確認する**

実行: `bunx vitest run src/renderer/stores/file-search-store.test.ts`

期待: FAIL。`Failed to resolve import "./file-search-store"`。

- [ ] **Step 3: ストアを実装する**

`src/renderer/stores/file-search-store.ts` を新規作成する。2 スペース、シングルクォート、セミコロンなし。

移植元 `file-explorer-store.ts` の 91-127 行（`ensureSearchStreamSubscription`）と 493-632 行（3 つのアクション本体）を持ってくる。**移植元からの変更は次の 4 点だけ**で、それ以外のロジック（先行入力による結果の絞り込み、`searchRequestId` の照合、`searchFileNames` の呼び出し順）は 1 行も変えない。

1. `searchInRoot` の第 1 引数に `rootPath: string` を追加し、`const { rootPath } = get()` を削除する
2. `rootPath` が無いときのエラー分岐（移植元 497-509 行、`searchError: 'No folder selected'` を設定する部分）を削除する。呼び出し側は常にパスを持っている
3. `searchResultTab` と `expandedSearchResultPaths` を状態に追加し、`setSearchResultTab` / `toggleExpandedSearchResult` / `clearExpandedSearchResults` を足す
4. `resetSearch` が `searchResultTab: 'content'` と `expandedSearchResultPaths: new Set()` も戻すようにする

```ts
import { create } from 'zustand'
import { useShallow } from 'zustand/shallow'
import type { FileSearchResult } from '@shared/types/filesystem.types'
import { filesystemApi } from '@/lib/api'

export type SearchResultTab = 'content' | 'files'

export interface FileSearchState {
  searchQuery: string
  searchResults: FileSearchResult[]
  searchFileNameMatches: string[]
  searchLoading: boolean
  searchError: string | null
  searchTruncated: boolean
  searchScannedFiles: number
  searchFailedFiles: number
  searchRequestId: number
  searchLastCompletedQuery: string
  /**
   * Which result list is showing, and which files have their matches expanded.
   *
   * These live in the store rather than in the view because the sidebar mounts
   * one view at a time: leaving the search view unmounts it, and component
   * state would drop the user's place every time they went to look at the tree.
   */
  searchResultTab: SearchResultTab
  expandedSearchResultPaths: Set<string>

  setSearchQuery: (query: string) => void
  searchInRoot: (rootPath: string, query: string, requestId: number) => Promise<void>
  resetSearch: () => void
  setSearchResultTab: (tab: SearchResultTab) => void
  toggleExpandedSearchResult: (filePath: string) => void
  clearExpandedSearchResults: () => void
}

let streamSubscribed = false

function ensureSearchStreamSubscription(
  set: (partial: Partial<FileSearchState>) => void,
  get: () => FileSearchState
): void {
  if (streamSubscribed) return
  streamSubscribed = true

  filesystemApi.onSearchContentBatch((event) => {
    const state = get()
    const activeId = `search-${state.searchRequestId}`
    if (event.searchId !== activeId) return

    const merged = new Map(state.searchResults.map((file) => [file.filePath, file]))
    for (const file of event.results) merged.set(file.filePath, file)

    set({
      searchResults: Array.from(merged.values()),
      searchTruncated: event.truncated || state.searchTruncated
    })
  })

  filesystemApi.onSearchContentDone((event) => {
    const state = get()
    const activeId = `search-${state.searchRequestId}`
    if (event.searchId !== activeId) return

    set({
      searchLoading: false,
      searchError: event.error ?? null,
      searchTruncated: event.truncated,
      searchScannedFiles: event.scannedFiles,
      searchFailedFiles: event.failedFiles,
      searchLastCompletedQuery: state.searchQuery.trim()
    })
  })
}

export const useFileSearchStore = create<FileSearchState>((set, get) => ({
  searchQuery: '',
  searchResults: [],
  searchFileNameMatches: [],
  searchLoading: false,
  searchError: null,
  searchTruncated: false,
  searchScannedFiles: 0,
  searchFailedFiles: 0,
  searchRequestId: 0,
  searchLastCompletedQuery: '',
  searchResultTab: 'content',
  expandedSearchResultPaths: new Set<string>(),

  setSearchQuery: (query: string): void => {
    set({ searchQuery: query })
  },

  searchInRoot: async (rootPath: string, query: string, requestId: number): Promise<void> => {
    const trimmed = query.trim()
    if (!trimmed || trimmed.length < 2) {
      const activeRequestId = get().searchRequestId
      if (activeRequestId > 0) {
        void filesystemApi.searchContentStreamCancel(`search-${activeRequestId}`)
      }
      set({
        searchLoading: false,
        searchError: null,
        searchResults: [],
        searchFileNameMatches: [],
        searchTruncated: false,
        searchScannedFiles: 0,
        searchFailedFiles: 0,
        searchRequestId: requestId
      })
      return
    }

    ensureSearchStreamSubscription(set, get)

    const activeRequestId = get().searchRequestId
    if (activeRequestId > 0) {
      void filesystemApi.searchContentStreamCancel(`search-${activeRequestId}`)
    }

    const { searchLastCompletedQuery, searchResults } = get()
    if (
      searchLastCompletedQuery &&
      trimmed.toLowerCase().startsWith(searchLastCompletedQuery.toLowerCase()) &&
      searchResults.length > 0
    ) {
      const filtered = searchResults
        .map((file) => ({
          ...file,
          matches: file.matches.filter((match) =>
            match.lineText.toLowerCase().includes(trimmed.toLowerCase())
          )
        }))
        .filter((file) => file.matches.length > 0)
      set({
        searchResults: filtered,
        searchFileNameMatches: [],
        searchLoading: true,
        searchError: null,
        searchRequestId: requestId,
        searchTruncated: false,
        searchScannedFiles: 0,
        searchFailedFiles: 0
      })
    } else {
      set({
        searchLoading: true,
        searchError: null,
        searchRequestId: requestId,
        searchResults: [],
        searchFileNameMatches: [],
        searchTruncated: false,
        searchScannedFiles: 0,
        searchFailedFiles: 0
      })
    }

    const streamStart = await filesystemApi.searchContentStreamStart(
      `search-${requestId}`,
      rootPath,
      trimmed
    )

    if (get().searchRequestId !== requestId) {
      void filesystemApi.searchContentStreamCancel(`search-${requestId}`)
      return
    }

    const fileNameResult = await filesystemApi.searchFileNames(rootPath, trimmed)
    if (get().searchRequestId === requestId && fileNameResult.success) {
      set({ searchFileNameMatches: fileNameResult.data.files })
    }

    if (!streamStart.success) {
      set({
        searchLoading: false,
        searchError: streamStart.error,
        searchResults: [],
        searchFileNameMatches: [],
        searchTruncated: false,
        searchScannedFiles: 0,
        searchFailedFiles: 0
      })
    }
  },

  resetSearch: (): void => {
    const activeRequestId = get().searchRequestId
    if (activeRequestId > 0) {
      void filesystemApi.searchContentStreamCancel(`search-${activeRequestId}`)
    }
    set({
      searchQuery: '',
      searchResults: [],
      searchFileNameMatches: [],
      searchLoading: false,
      searchError: null,
      searchTruncated: false,
      searchScannedFiles: 0,
      searchFailedFiles: 0,
      searchRequestId: 0,
      searchLastCompletedQuery: '',
      searchResultTab: 'content',
      expandedSearchResultPaths: new Set<string>()
    })
  },

  setSearchResultTab: (tab: SearchResultTab): void => {
    set({ searchResultTab: tab })
  },

  toggleExpandedSearchResult: (filePath: string): void => {
    const next = new Set(get().expandedSearchResultPaths)
    if (next.has(filePath)) {
      next.delete(filePath)
    } else {
      next.add(filePath)
    }
    set({ expandedSearchResultPaths: next })
  },

  clearExpandedSearchResults: (): void => {
    set({ expandedSearchResultPaths: new Set<string>() })
  }
}))

export function useFileSearch(): Pick<
  FileSearchState,
  | 'searchQuery'
  | 'searchResults'
  | 'searchFileNameMatches'
  | 'searchLoading'
  | 'searchError'
  | 'searchTruncated'
  | 'searchScannedFiles'
  | 'searchFailedFiles'
  | 'searchLastCompletedQuery'
  | 'searchResultTab'
  | 'expandedSearchResultPaths'
> {
  return useFileSearchStore(
    useShallow((state) => ({
      searchQuery: state.searchQuery,
      searchResults: state.searchResults,
      searchFileNameMatches: state.searchFileNameMatches,
      searchLoading: state.searchLoading,
      searchError: state.searchError,
      searchTruncated: state.searchTruncated,
      searchScannedFiles: state.searchScannedFiles,
      searchFailedFiles: state.searchFailedFiles,
      searchLastCompletedQuery: state.searchLastCompletedQuery,
      searchResultTab: state.searchResultTab,
      expandedSearchResultPaths: state.expandedSearchResultPaths
    }))
  )
}

export function useFileSearchActions(): Pick<
  FileSearchState,
  | 'setSearchQuery'
  | 'searchInRoot'
  | 'resetSearch'
  | 'setSearchResultTab'
  | 'toggleExpandedSearchResult'
  | 'clearExpandedSearchResults'
> {
  return useFileSearchStore(
    useShallow((state) => ({
      setSearchQuery: state.setSearchQuery,
      searchInRoot: state.searchInRoot,
      resetSearch: state.resetSearch,
      setSearchResultTab: state.setSearchResultTab,
      toggleExpandedSearchResult: state.toggleExpandedSearchResult,
      clearExpandedSearchResults: state.clearExpandedSearchResults
    }))
  )
}
```

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/stores/file-search-store.test.ts`

期待: PASS、7 件。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/stores/file-search-store.ts src/renderer/stores/file-search-store.test.ts
git commit -m "feat(search): 検索の状態を専用ストアに切り出す"
```

---

### Task 2: 検索ビューのコンポーネントを新設する

**Files:**
- Create: `src/renderer/components/file-search/FileSearch.tsx`
- Test: `src/renderer/components/file-search/FileSearch.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `useFileSearch` / `useFileSearchActions`
- Produces: `FileSearch({ folderPath }: { folderPath: string }): React.JSX.Element`

移植元は `src/renderer/components/file-explorer/FileExplorer.tsx`。**この Task では移植元を変更しない**（Task 4 で削除する）。持ってくるのは次の範囲。

- 90-118 行 — 検索由来の派生値。ただし `isTreeVisible`（97-103 行）は持ってこない。`totalContentMatches`（108-111 行）も**持ってこない**（どこからも参照されていないデッドコード）
- 120-135 行 — タブ自動選択の 2 つの effect
- 144-151 行 — リセットの 2 つの effect
- 153-172 行 — デバウンス effect
- 666-715 行 — `handleSearchMatchClick`
- 717-732 行 — `getFileLabel`
- 734-770 行付近 — `renderHighlightedLine`
- 863-888 行 — 検索欄の JSX
- 937-1114 行 — 検索結果の JSX

**移植時の変更点:**

1. `rootPath` を参照している箇所を `folderPath` に置き換える。`folderPath` は必ず非空文字列なので、`if (!rootPath) return` のガード（デバウンス effect の 158-160 行）は削除する
2. `searchInRoot(normalizedSearchQuery, id)` → `searchInRoot(folderPath, normalizedSearchQuery, id)`
3. `searchResultTab` / `expandedSearchResultPaths` は `useState` ではなくストアから読む。`setSearchResultTab` / `toggleExpandedSearchResult` / `clearExpandedSearchResults` を使う
4. ローカルの `toggleExpandedSearchResult` 関数（`setExpandedSearchResultPaths` を使う版）は削除し、ストアのアクションを使う
5. `setExpandedSearchResultPaths(new Set())` の 2 箇所は `clearExpandedSearchResults()` に置き換える
6. 検索結果の JSX を包む条件 `{rootPath && !rootLoadError && isSearchActive && (` は `{isSearchActive && (` にする。`rootLoadError` は検索ビューに存在しない
7. ルート要素を用意する。`FileExplorer` のヘッダー（849-861 行）に相当する見出しを持たせ、`id="file-search-panel"` と `data-focus-target` を付ける。エクスプローラーと同じくフォーカス領域の着地点になる
8. `userSelectedTabRef` はコンポーネントローカルの `useRef` のまま残す（「ユーザーが明示的にタブを選んだか」は永続化する意味がない）

**コンポーネントの骨格:**

```tsx
export function FileSearch({ folderPath }: FileSearchProps): React.JSX.Element {
	const {
		searchQuery,
		searchResults,
		searchFileNameMatches,
		searchLoading,
		searchError,
		searchTruncated,
		searchScannedFiles,
		searchFailedFiles,
		searchLastCompletedQuery,
		searchResultTab,
		expandedSearchResultPaths,
	} = useFileSearch();
	const {
		setSearchQuery,
		searchInRoot,
		resetSearch,
		setSearchResultTab,
		toggleExpandedSearchResult,
		clearExpandedSearchResults,
	} = useFileSearchActions();

	const searchDebounceRef = useRef<number | null>(null);
	const searchRequestIdRef = useRef(0);
	const userSelectedTabRef = useRef(false);

	// …移植した派生値と effect…

	return (
		<div
			id="file-search-panel"
			className="relative flex flex-col bg-background text-foreground rounded-xl h-full"
			tabIndex={0}
			data-focus-target
		>
			{/* Header */}
			<div className="flex items-center px-3 h-10 border-b border-border flex-shrink-0 rounded-t-xl">
				<span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
					Search
				</span>
			</div>

			{/* …移植した検索欄と結果リスト… */}
		</div>
	);
}
```

リセット effect は `folderPath` を見る形になる。

```tsx
	useEffect(() => {
		resetSearch();
	}, [folderPath, resetSearch]);

	useEffect(() => {
		clearExpandedSearchResults();
	}, [trimmedSearchQuery, clearExpandedSearchResults]);
```

`resetSearch` が展開状態も戻すため、1 つ目の effect から `clearExpandedSearchResults` の呼び出しは不要になる。

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/components/file-search/FileSearch.test.tsx` を新規作成する。

移植元は `src/renderer/components/file-explorer/FileExplorer.test.tsx` の検索関連 10 件。移植元での名前は次のとおり。

1. `renders the refreshed search helper state for short queries while keeping the tree visible`
2. `renders search tabs and grouped content results with compact hierarchy`
3. `opens file-name search results with existing editor behavior`
4. `opens content search matches at the matched line`
5. `renders empty and degraded search states clearly`
6. `renders loading and error search states`
7. `keeps tabs visible and selectable while loading continues`
8. `surfaces partial-error messaging alongside current results`
9. `does not show expand/collapse controls when a file has exactly three matches`
10. `shows only the first three content hits until expanded`

**移植時の変更点:**

- モック先を `@/stores/file-explorer-store` から `@/stores/file-search-store` に変える。`useFileSearch` / `useFileSearchActions` を返す形にする
- モック状態は検索フィールドだけにする。`rootPath` / `directoryContents` / `selectedPaths` / `clipboard` / `rootLoadError` は不要。`searchResultTab` と `expandedSearchResultPaths` を足す
- `render(<FileExplorer />)` → `render(<FileSearch folderPath="/folder" />)`
- 各テスト冒頭の `mockSearchState.rootPath = '/folder'` と `mockSearchState.directoryContents = ...` の行は削除する
- 1 件目は「短いクエリのヘルパー表示」だけを検証する。末尾の `expect(screen.getAllByTestId('tree-node').length).toBeGreaterThan(0)` は削除し、テスト名も `renders the helper state for queries that are too short` にする
- 7 件目と 10 件目はタブの切り替えや展開の操作を伴う。これらはストアのアクションを呼ぶようになるため、モックしたアクションが呼ばれたことを確認する形に変える。例:

```tsx
    fireEvent.click(screen.getByRole('tab', { name: /Files 1/i }))

    expect(mockSetSearchResultTab).toHaveBeenCalledWith('files')
```

  展開についても同様に `expect(mockToggleExpandedSearchResult).toHaveBeenCalledWith('/folder/src/FileExplorer.tsx')` を確認する。表示が切り替わったことの確認は、`mockSearchState.searchResultTab` / `mockSearchState.expandedSearchResultPaths` を書き換えて `rerender` する形にする

これに 1 件追加する。

```tsx
  it('clears the search when the folder changes', () => {
    const { rerender } = render(<FileSearch folderPath="/folder" />)
    mockResetSearch.mockClear()

    rerender(<FileSearch folderPath="/other-folder" />)

    expect(mockResetSearch).toHaveBeenCalled()
  })
```

- [ ] **Step 2: 失敗を確認する**

実行: `bunx vitest run src/renderer/components/file-search/FileSearch.test.tsx`

期待: FAIL。`Failed to resolve import "./FileSearch"`。

- [ ] **Step 3: コンポーネントを実装する**

上の「移植時の変更点」と骨格に従って `src/renderer/components/file-search/FileSearch.tsx` を作る。タブインデント、ダブルクォート、セミコロンあり。

`FileExplorer.tsx` から移植する範囲は上に列挙したとおり。JSX の見た目とクラス名は 1 文字も変えない。

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/components/file-search/FileSearch.test.tsx`

期待: PASS、11 件。

- [ ] **Step 5: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/components/file-search/
git commit -m "feat(search): 検索専用のサイドバービューを追加する"
```

---

### Task 3: サイドバーに検索ビューを登録する

**Files:**
- Modify: `src/renderer/sidebar-views.tsx:49-66`
- Modify: `src/renderer/types/settings.ts:49`（`SidebarViewId`）と 282-300 行付近（ショートカット定義）
- Modify: `src/renderer/stores/keyboard-shortcuts-store.ts:263-268`（`SHORTCUT_PRIORITY`）
- Test: `src/renderer/hooks/use-sidebar-view.test.ts`

**Interfaces:**
- Consumes: Task 2 の `FileSearch`
- Produces: `SidebarViewId` に `'search'`、ショートカット id `'toggleSearch'`

**注意:** `use-sidebar-view.test.ts` は `SIDEBAR_VIEWS` をモックせず実物を使い、`SIDEBAR_VIEWS[0]` が `explorer` であることに依存したテストがある（`falls back to the first view when the stored one is unknown`）。**検索エントリは配列の 2 番目に置く**こと。先頭に置くと既存テストが壊れる。

**注意:** `WorkspaceLayout.tsx` は変更しない。`SIDEBAR_VIEWS.find((view) => view.shortcutId === shortcutId)` でビューを引く汎用処理があり、新しいビューはそこを自動的に通る。

- [ ] **Step 1: 失敗するテストを書く**

`src/renderer/hooks/use-sidebar-view.test.ts` の `describe('useSidebarView', ...)` の中に追加する。2 スペース、シングルクォート。

```ts
  it('switches to the search view', async () => {
    const { result } = renderHook(() => useSidebarView())

    await result.current.switchTo('search')

    expect(mockUpdateAppSetting).toHaveBeenCalledWith('sidebarView', 'search')
  })

  it('lists the search view between the explorer and source control', () => {
    const { result } = renderHook(() => useSidebarView())

    expect(result.current.views.map((view) => view.id)).toEqual([
      'explorer',
      'search',
      'git'
    ])
  })
```

- [ ] **Step 2: 失敗を確認する**

実行: `bunx vitest run src/renderer/hooks/use-sidebar-view.test.ts`

期待: FAIL。`lists the search view...` が `['explorer', 'git']` を受け取って落ちる。`switchTo('search')` は型エラーになる。

- [ ] **Step 3: `SidebarViewId` とショートカットを追加する**

`src/renderer/types/settings.ts`（タブ、ダブルクォート、セミコロンあり）の 49 行を書き換える。

```ts
export type SidebarViewId = "explorer" | "search" | "git";
```

同ファイルの `DEFAULT_KEYBOARD_SHORTCUTS` で、`toggleFileExplorer` の定義の直後に追加する。

```ts
	toggleSearch: {
		id: "toggleSearch",
		label: "Show Search",
		description: "Switch the sidebar to the search view",
		defaultKey: "ctrl+shift+f",
	},
```

- [ ] **Step 4: ショートカットの優先順位に登録する**

`src/renderer/stores/keyboard-shortcuts-store.ts` の `SHORTCUT_PRIORITY` で、`'toggleFileExplorer'` の直後に足す。

```ts
  'toggleFileExplorer',
  'toggleSearch',
  'toggleSourceControl',
```

- [ ] **Step 5: ビューを登録する**

`src/renderer/sidebar-views.tsx`（2 スペース、シングルクォート、セミコロンなし）の import に `Search` アイコンと `FileSearch` を足す。

```tsx
import { FolderTree, GitBranch, Search } from 'lucide-react'
import { FileSearch } from '@/components/file-search/FileSearch'
```

`SIDEBAR_VIEWS` の `explorer` エントリと `git` エントリの**間**に挿入する。

```tsx
  {
    id: 'search',
    shortcutId: 'toggleSearch',
    title: 'Search',
    icon: Search,
    width: { min: 260, max: 720, default: 320, storageKey: 'shoji:file-search-width' },
    render: (folder) => <FileSearch folderPath={folder.path} />
  },
```

- [ ] **Step 6: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/hooks/use-sidebar-view.test.ts`

期待: PASS。既存の 7 件と新規の 2 件すべて。

- [ ] **Step 7: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/sidebar-views.tsx src/renderer/types/settings.ts src/renderer/stores/keyboard-shortcuts-store.ts src/renderer/hooks/use-sidebar-view.test.ts
git commit -m "feat(search): 検索をサイドバーのビューとして登録する"
```

---

### Task 4: エクスプローラーから検索を削除する

ここまでで検索ビューが動いている。エクスプローラー側の検索欄は今も残っており、入口が 2 つある状態。この Task で古い方を消す。

**Files:**
- Modify: `src/renderer/components/file-explorer/FileExplorer.tsx`
- Modify: `src/renderer/components/file-explorer/FileExplorer.test.tsx`
- Modify: `src/renderer/stores/file-explorer-store.ts`

**Interfaces:**
- Consumes: なし
- Produces: なし（削除のみ。公開インターフェースからは検索関連が消える）

- [ ] **Step 1: 検索テストを削除する**

`src/renderer/components/file-explorer/FileExplorer.test.tsx` から次を削除する。

- Task 2 で列挙した検索テスト 10 件すべて（`renders the refreshed search helper state for short queries while keeping the tree visible` を含む。Task 2 で `FileSearch.test.tsx` に移した 1 件目がこれ）
- `describe('h/j/k/l navigation', ...)` の中の次の 2 件。どちらも検索クエリを立てた状態を前提にしており、検索欄が無くなるとその状態を作れなくなる
  - `ignores the keys while search results are showing`
  - `moves the selection on j while a too-short query keeps the tree visible`
- `mockExplorerState` から検索フィールド 10 個と、`beforeEach` の対応するリセット行
- `useFileExplorerActions` のモックから `setSearchQuery` / `searchInRoot` / `resetSearch` と、対応する `mockSetSearchQuery` / `mockSearchInRoot` / `mockResetSearch` の宣言

`ignores the keys while the root error view replaces the tree` は**残す**。`rootLoadError` は検索とは無関係にエクスプローラー側に残るため。

- [ ] **Step 2: 削除後にテストが落ちることを確認する**

実行: `bunx vitest run src/renderer/components/file-explorer/FileExplorer.test.tsx`

期待: FAIL。`FileExplorer.tsx` がまだ `useFileExplorer()` から検索フィールドを読み、`useFileExplorerActions()` から検索アクションを読んでいるため、モックに無いものを触って落ちる。

この赤は「コンポーネントがまだ検索に依存している」ことの証明であり、次のステップで消える。

- [ ] **Step 3: コンポーネントから検索を削除する**

`src/renderer/components/file-explorer/FileExplorer.tsx` から次を削除する。行番号は削除前のもの。

- 46-54 行 — `useFileExplorer()` の分割代入から検索フィールド 9 個
- 70-72 行 — `useFileExplorerActions()` の分割代入から `setSearchQuery` / `searchInRoot` / `resetSearch`
- 81-82 行 — `searchResultTab` / `expandedSearchResultPaths` の `useState`
- 85-87 行 — `searchDebounceRef` / `searchRequestIdRef` / `userSelectedTabRef`
- 90-96 行と 104-118 行 — 検索由来の派生値すべて
- 120-135 行 — タブ自動選択の 2 つの effect
- 144-151 行 — リセットの 2 つの effect
- 153-172 行 — デバウンス effect
- 666-715 行 — `handleSearchMatchClick`
- 717-732 行 — `getFileLabel`
- 734-770 行付近 — `renderHighlightedLine`
- ローカルの `toggleExpandedSearchResult`
- 863-888 行 — 検索欄の JSX（前後の空行ごと）
- 937-1114 行 — 検索結果の JSX

`isTreeVisible`（97-103 行）は次のように縮める。コメントはそのまま残す。

```tsx
	// Shared by the JSX guard and the h/j/k/l keydown gate so a bare keystroke
	// can never act on a tree the user cannot actually see on screen.
	const isTreeVisible = Boolean(rootPath && rootEntries && !rootLoadError);
```

import の整理（使用箇所を確認済み。次のとおりに変える）:

- 2 行目を `import { ChevronsDownUp } from "lucide-react";` にする。`LoaderCircle` は検索結果内、`Search` と `X` は検索欄でしか使われていない。`ChevronsDownUp` は Collapse All ボタンで使うので残す
- `AlertCircle` も外す。**削除前の時点で既にどこからも参照されていない**（`import` 行にあるだけ）。この機会に一緒に落とす
- 3 行目の `import { cn } from "@/lib/utils";` を削除する。`cn` は検索結果のタブ 2 箇所でしか使われていない

- [ ] **Step 4: テストが通ることを確認する**

実行: `bunx vitest run src/renderer/components/file-explorer/FileExplorer.test.tsx`

期待: PASS、16 件。内訳はツリー描画・ローディング・ルートエラーと再試行・フォーカス領域の 5 件と、h/j/k/l の 11 件。

続けて `bun run lint` と `bun run typecheck` を実行し、未使用の変数や import が残っていないことを確認する。

- [ ] **Step 5: ストアから検索を削除する**

`src/renderer/stores/file-explorer-store.ts` から次を削除する。行番号は削除前のもの。

- 57-66 行 — `FileExplorerState` の検索フィールド 10 個
- 86-88 行 — `setSearchQuery` / `searchInRoot` / `resetSearch` の型宣言
- 91-127 行 — `streamSubscribed` と `ensureSearchStreamSubscription`
- 139-148 行 — 初期値の検索フィールド 10 個
- 152-155 行 — `setRootPath` 冒頭の `searchRequestId` を見たストリームキャンセル。`const { expandedDirs, searchRequestId } = get()` は `const { expandedDirs } = get()` にする
- 167-177 行 — `setRootPath` の `set()` から検索フィールドのリセット 10 個
- 493-632 行 — 3 つのアクションの実装
- 644 行付近と 656-664 行 — `useFileExplorer` の `Pick` と返却オブジェクトから検索フィールド
- 687-689 行と 709-711 行 — `useFileExplorerActions` の `Pick` と返却オブジェクトから検索アクション

`FileSearchResult` の import が未使用になるので外す。

- [ ] **Step 6: ストアのテストが通ることを確認する**

実行: `bunx vitest run src/renderer/stores/file-explorer-store.test.ts`

期待: PASS。`file-explorer-store.test.ts` に検索専用のテストは無く、`setRootPath` のテストも検索フィールドを検証していないため、既存テストの変更は要らない。

落ちる場合は、想定外に検索フィールドを参照しているテストがあるということなので、そのテストを読んでから対応する。

- [ ] **Step 7: 検証してコミットする**

```bash
bun run lint && bun run typecheck && bun run test
git add src/renderer/components/file-explorer/ src/renderer/stores/file-explorer-store.ts
git commit -m "refactor(explorer): エクスプローラーから検索を取り除く"
```

---

### Task 5: 実機確認

自動テストは jsdom 上で動くため、実際のビュー切り替えとショートカットだけは手で確認する。

**Files:** なし（コード変更なし）

**Interfaces:**
- Consumes: Task 1〜4 の全変更
- Produces: なし

- [ ] **Step 1: アプリを起動する**

実行: `bun run dev`

Rust のビルドを伴うため、初回は数分かかる。

- [ ] **Step 2: 挙動を確認する**

1. アクティビティバーに検索アイコンが増えており、クリックで検索ビューが開く
2. `Ctrl+Shift+F` で検索ビューが開く。既に開いているときは何も壊れない
3. エクスプローラー上部に検索欄が無い
4. 検索して結果が出る。ファイル名タブと内容タブの両方
5. 内容の結果をクリックすると、該当行にカーソルが立った状態でファイルが開く
6. 検索したままエクスプローラーに切り替え、検索ビューに戻ると、**結果・選択中のタブ・展開状態がそのまま残っている**
7. フォルダを切り替えると検索結果が消える
8. エクスプローラーで h/j/k/l が今までどおり動く
9. 検索ビューの幅を変えてアプリを再起動すると、幅が復元される

- [ ] **Step 3: 結果を報告する**

想定と違う挙動があれば、どのステップがどう違ったかを添えて報告する。全て想定どおりならその旨を報告する。
