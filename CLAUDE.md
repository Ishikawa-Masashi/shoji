# CLAUDE.md

Claude Code (claude.ai/code) がこのリポジトリで作業する際のガイド。

## ドキュメントの位置づけ

詳細ドキュメントは `docs/`、タスク別の読み順は `AGENTS.md`。本ファイルはそれらの置き換えではなく、日常的に必要なコマンドと、複数ファイルを読まないと分からない構造・落とし穴のみ。

- `docs/project-context.md` — 実装前に読むルール集（strict TS、アダプタ境界、アンチパターン）
- `docs/architecture.md` — レンダラ／ネイティブ両側の詳細アーキテクチャ
- `docs/api-contracts.md` — Tauri IPC のコマンド・イベント契約
- `AGENTS.md` — 作業領域別の docs ルーティング

## コマンド

パッケージマネージャは **bun**（CI・pre-commit フックとも bun）。

```bash
bun run dev          # Tauri 開発起動（Rust のビルドを伴うため初回は数分かかる）
bun run lint         # eslint .
bun run typecheck    # tsconfig.node.json と tsconfig.web.json の両方を検証
bun run test         # vitest run
bun run test:watch
```

変更完了前に `lint` / `typecheck` / `test` の3つを通す = CI と同じ検証フロー。

単一テストの実行:

```bash
bunx vitest run src/renderer/stores/filer-store.test.ts        # ファイル単位
bunx vitest run -t "returns parent directory" <file>            # テスト名で絞り込み
```

Rust 側（CI が実行）:

```bash
cd src-tauri && cargo check --all-targets && cargo test && cargo clippy --all-targets -- -D warnings
```

## 依存関係は必ず bun で操作する

追跡されているロックファイルは **`bun.lock` だけ**。`npm install` → 追跡外の `package-lock.json` 生成 + node_modules が npm の解決規則で再構築 → **依存が二重化**。実例: `@codemirror/state` が入れ子で 8 コピーに増殖 → `@codemirror/merge` の `instanceof` 判定が破壊 →「Unrecognized extension value in extension set」で差分描画が失敗。

```bash
bun add <pkg>            # 追加
bun add --exact <pkg>    # バージョン固定で追加
bun install              # ロックファイルから復元
bun install --force      # overrides を追加した後など、解決をやり直したいとき
```

同じライブラリの複数バージョンが同居すると壊れる依存（代表は CodeMirror 系）は、`package.json` の `overrides` で単一バージョンに固定。バンドラ側の `resolve.dedupe` で隠すのは対症療法 + `vitest.config.ts` には効かない → 避ける。

`lint-staged.config.js` は **JS ファイルのみ**が対象（typescript-eslint 撤去 → TS/TSX は `tsc` が担当）。commit 時の `lint-staged could not find any staged files matching configured tasks.` は正常で、設定ミスではない。

bun が入っていない環境では `git commit` が `bun: command not found` で失敗。コードの問題ではない → `npm run typecheck` で同等の検証を済ませたうえで `--no-verify` を使い、バイパスした事実を明示。ただし依存の追加・更新は bun がある環境で行う。

## アーキテクチャの要点

### 3層の境界

```
src/renderer/   React 18 レンダラ。UI・状態・オーケストレーション
src/shared/     型と契約のみ。ランタイム中立に保つ（UI も Tauri 呼び出しも置かない）
src-tauri/      Rust ランタイム。PTY・子 webview・マイグレーション・OS 連携
```

**最重要の規約:** コンポーネントやストアから Tauri API を直接呼ばず、`src/renderer/lib/` のアダプタ経由。`tauri-*.ts` がネイティブ実装、`*-api.ts` がその上のファサード。この継ぎ目のおかげでレンダラのテストが jsdom で動作。迂回すると広範囲がテスト不能。

Rust 側のコマンドは `IpcResult<T>` で統一。レンダラ側は `{ success: true, data } | { success: false, error }` を判別して扱う。

### ストア駆動

状態は `src/renderer/stores/` の Zustand ストア、副作用は `src/renderer/hooks/` のフック。React Query は非同期キャッシュ層であって、アプリ状態の置き場ではない。新しいグローバル状態の仕組みを足す前に既存ストアのパターンを踏襲。

主要ドメインは workspace（ペインツリー）／terminal／editor／browser-session／project。`workspace-store.ts` のペインツリーを `PaneRenderer.tsx` が再帰的に描画し、`PaneContent.tsx` が葉ノードをエディタ・ブラウザの各サーフェスに対応付ける。ここがこのアプリを「ターミナル」ではなく「ワークスペースシェル」たらしめている中核。

ターミナルはペインツリーには入らない。下辺ドックの `TerminalPanel.tsx` が唯一のホスト（`WorkspaceTab` に terminal 種別は存在しない）。新規ターミナルの生成経路は `hooks/use-panel-terminal.ts` の `useCreatePanelTerminal` に一本化されており、ショートカットもコマンドパレットもここを通してドックを開く。

### 2つのブートストラップ

- `src/renderer/tauri-main.tsx` → 常に `TauriApp`（デスクトップの正規経路）
- `src/renderer/main.tsx` → `__TAURI_INTERNALS__` の有無で `TauriApp` / ブラウザ安全な `App` を切り替え

アプリ初期化に触る変更は両経路への影響を確認。

## エイリアスがツールごとに異なる

`@` の解決先が設定ファイルごとに違う。最も踏みやすい落とし穴。

- `tsconfig.web.json` → `src/renderer`
- `vitest.config.ts` → `src/renderer`
- `vite.config.tauri.ts` → `src/renderer`
- `vite.config.ts` → **`src`**（他と異なる）

新規コードでは意図が明確な `@renderer/*` と `@shared/*` を優先。`vite.config.ts`（汎用）と `vite.config.tauri.ts`（Tauri 本番経路、`build:frontend:tauri` が使用）は両方とも現役 → 片方だけ見て判断しない。

## テストの規約

- テストは実装と同じディレクトリに `*.test.ts` / `*.test.tsx` で置く（`vitest.config.ts` の `include` は `src/**/*.test.{ts,tsx}`）
- 環境は jsdom。実際の Tauri ランタイムを前提にしない
- ネイティブ依存はアダプタ境界でモック。`vi.mock('@/lib/api', ...)` のようにファサードを差し替えるのが既存パターン
- 端末・ワークスペース状態・デスクトップ連携まわりの修正には回帰テストを添える

## Git

コンベンショナルコミット（`feat:` `fix:` `docs:` `refactor:` `test:` `chore:`）、メッセージは日本語。`dev` がメインブランチ。
