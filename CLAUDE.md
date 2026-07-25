# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## ドキュメントの位置づけ

このリポジトリには生成済みの詳細ドキュメントが `docs/` にあり、`AGENTS.md` がタスク別の読み順を案内しています。本ファイルはそれらを置き換えるものではなく、日常的に必要なコマンドと、複数ファイルを読まないと分からない構造・落とし穴だけをまとめたものです。

- `docs/project-context.md` — 実装前に読むべきルール集（strict TS、アダプタ境界、アンチパターン）
- `docs/architecture.md` — レンダラ／ネイティブ両側の詳細アーキテクチャ
- `docs/api-contracts.md` — Tauri IPC のコマンド・イベント契約
- `AGENTS.md` — 作業領域別にどの docs を読むかのルーティング

## コマンド

```bash
npm run dev          # Tauri 開発起動（Rust のビルドを伴うため初回は数分かかる）
npm run lint         # eslint .
npm run typecheck    # tsconfig.node.json と tsconfig.web.json の両方を検証
npm test             # vitest run
npm run test:watch
```

変更完了前に `lint` / `typecheck` / `test` の3つを通すのが CI と同じ検証フローです。

単一テストの実行：

```bash
npx vitest run src/renderer/stores/filer-store.test.ts        # ファイル単位
npx vitest run -t "returns parent directory" <file>            # テスト名で絞り込み
```

Rust 側（CI が実行するもの）：

```bash
cd src-tauri && cargo check --all-targets && cargo test && cargo clippy --all-targets -- -D warnings
```

## パッケージマネージャの不一致に注意

CI（`.github/workflows/pr-validation.yml`）は **npm** を使いますが、`.husky/pre-commit` と `lint-staged.config.js` は **bun / bunx** を前提にしています。bun が入っていない環境では `git commit` が `bun: command not found` で失敗します。その場合はコードの問題ではないので、`npm run typecheck` と `npx eslint` で同等の検証を済ませたうえで `--no-verify` を使い、バイパスした事実を明示してください。

ロックファイルが `package-lock.json` / `bun.lock` / `pnpm-lock.yaml` の3つ共存している点にも注意。CI に合わせて npm を既定にするのが無難です。

## アーキテクチャの要点

### 3層の境界

```
src/renderer/   React 18 レンダラ。UI・状態・オーケストレーション
src/shared/     型と契約のみ。ランタイム中立に保つ（UI も Tauri 呼び出しも置かない）
src-tauri/      Rust ランタイム。PTY・子 webview・マイグレーション・OS 連携
```

**最重要の規約:** コンポーネントやストアから Tauri API を直接呼ばず、`src/renderer/lib/` のアダプタ経由にすること。`tauri-*.ts` がネイティブ実装、`*-api.ts` がその上のファサードという対応になっており、この継ぎ目があるおかげでレンダラのテストが jsdom で動きます。ここを迂回すると広範囲がテスト不能になります。

Rust 側のコマンドは `IpcResult<T>` で統一されており、レンダラ側は `{ success: true, data } | { success: false, error }` を判別して扱います。

### ストア駆動

状態は `src/renderer/stores/` の Zustand ストアが持ち、副作用は `src/renderer/hooks/` のフックが担います。React Query は非同期キャッシュ層であって、アプリ状態の置き場ではありません。新しいグローバル状態の仕組みを足す前に既存ストアのパターンを踏襲してください。

主要ドメインは workspace（ペインツリー）／terminal／editor／browser-session／project で、`workspace-store.ts` のペインツリーを `PaneRenderer.tsx` が再帰的に描画し、`PaneContent.tsx` が葉ノードをエディタ・ブラウザの各サーフェスに対応付けます。ここがこのアプリを「ターミナル」ではなく「ワークスペースシェル」たらしめている中核です。

ターミナルはペインツリーには入らず、下辺ドックの `TerminalPanel.tsx` が唯一のホストです（`WorkspaceTab` に terminal 種別は存在しません）。新規ターミナルの生成経路は `hooks/use-panel-terminal.ts` の `useCreatePanelTerminal` に一本化されており、ショートカットもコマンドパレットもここを通してドックを開きます。

### 2つのブートストラップ

- `src/renderer/tauri-main.tsx` → 常に `TauriApp`（デスクトップの正規経路）
- `src/renderer/main.tsx` → `__TAURI_INTERNALS__` の有無で `TauriApp` / ブラウザ安全な `App` を切り替え

アプリ初期化に触る変更は両経路への影響を確認してください。

## エイリアスがツールごとに異なる

`@` の解決先が設定ファイルごとに違います。ここが最も踏みやすい落とし穴です。

| 設定 | `@` の解決先 |
| --- | --- |
| `tsconfig.web.json` | `src/renderer` |
| `vitest.config.ts` | `src/renderer` |
| `vite.config.tauri.ts` | `src/renderer` |
| `vite.config.ts` | **`src`**（他と異なる） |

新規コードでは意図が明確な `@renderer/*` と `@shared/*` を優先してください。また `vite.config.ts`（汎用）と `vite.config.tauri.ts`（Tauri 本番経路、`build:frontend:tauri` が使用）は両方とも現役なので、片方だけ見て判断しないこと。

## テストの規約

- テストは実装と同じディレクトリに `*.test.ts` / `*.test.tsx` で置く（`vitest.config.ts` の `include` は `src/**/*.test.{ts,tsx}`）
- 環境は jsdom。実際の Tauri ランタイムを前提にしない
- ネイティブ依存はアダプタ境界でモックする。`vi.mock('@/lib/api', ...)` のようにファサードを差し替えるのが既存パターン
- 端末・ワークスペース状態・デスクトップ連携まわりの修正には回帰テストを添える

## Git

コンベンショナルコミット（`feat:` `fix:` `docs:` `refactor:` `test:` `chore:`）を使い、メッセージは日本語で記述します。`dev` がメインブランチです。
