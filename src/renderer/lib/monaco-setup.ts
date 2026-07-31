import * as monaco from 'monaco-editor'
import { watchMonacoTheme } from '@/hooks/use-monaco-theme'
import type { editor } from 'monaco-editor'
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import cssWorker from 'monaco-editor/language/css/css.worker.js?worker'
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker'
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker'

/**
 * Monaco bootstrap.
 *
 * Monaco runs its language services in web workers and asks `MonacoEnvironment`
 * for one per language. Vite's `?worker` imports bundle them as local chunks,
 * which is what the Tauri CSP allows (`worker-src 'self' blob:`) — the default
 * CDN loader would be blocked.
 *
 * Import this module for its side effect before creating any editor.
 */

declare global {
  interface Window {
    MonacoEnvironment?: monaco.Environment
  }
}

let configured = false

/**
 * Look and feel shared by the editor and the diff view, so a style change lands
 * in both. Behavioural options stay with each hook.
 */
export const BASE_EDITOR_OPTIONS = {
  automaticLayout: true,
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  fontSize: 13,
  lineHeight: 21,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  // The pane is small; a thin scrollbar keeps more room for code
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 }
} as const satisfies editor.IEditorOptions

export function setupMonaco(): void {
  if (configured) return
  configured = true

  window.MonacoEnvironment = {
    getWorker(_workerId, label) {
      switch (label) {
        case 'json':
          return new jsonWorker()
        case 'css':
        case 'scss':
        case 'less':
          return new cssWorker()
        case 'html':
        case 'handlebars':
        case 'razor':
          return new htmlWorker()
        case 'typescript':
        case 'javascript':
          return new tsWorker()
        default:
          return new editorWorker()
      }
    }
  }

  // The editor opens files one at a time with no project graph behind them, so
  // cross-file resolution would only produce phantom "cannot find module"
  // errors. Syntax errors are still reported.
  for (const defaults of [
    monaco.typescript.typescriptDefaults,
    monaco.typescript.javascriptDefaults
  ]) {
    defaults.setDiagnosticsOptions({
      noSemanticValidation: true,
      noSyntaxValidation: false
    })
    defaults.setCompilerOptions({
      target: monaco.typescript.ScriptTarget.ESNext,
      allowNonTsExtensions: true,
      moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
      jsx: monaco.typescript.JsxEmit.ReactJSX,
      allowJs: true
    })
  }

  watchMonacoTheme()
}

export { monaco }
