import type { Extension } from '@codemirror/state'

// Cache loaded language extensions
const languageCache = new Map<string, Extension>()

/**
 * Lazily load the CodeMirror language support for a `detectLanguage` id.
 * Chunks are imported on demand and cached, so opening several files of the
 * same type costs one import. Returns null for plain text and unknown ids.
 */
export async function loadLanguageExtension(lang: string): Promise<Extension | null> {
  if (languageCache.has(lang)) {
    return languageCache.get(lang)!
  }

  let extension: Extension | null = null

  try {
    switch (lang) {
      case 'javascript':
      case 'typescript': {
        const { javascript } = await import('@codemirror/lang-javascript')
        extension = javascript({ typescript: lang === 'typescript', jsx: true })
        break
      }
      case 'json': {
        const { json } = await import('@codemirror/lang-json')
        extension = json()
        break
      }
      case 'css': {
        const { css } = await import('@codemirror/lang-css')
        extension = css()
        break
      }
      case 'html': {
        const { html } = await import('@codemirror/lang-html')
        extension = html()
        break
      }
      case 'markdown': {
        const { markdown } = await import('@codemirror/lang-markdown')
        extension = markdown()
        break
      }
      case 'python': {
        const { python } = await import('@codemirror/lang-python')
        extension = python()
        break
      }
      case 'rust': {
        const { rust } = await import('@codemirror/lang-rust')
        extension = rust()
        break
      }
      case 'yaml': {
        const { yaml } = await import('@codemirror/lang-yaml')
        extension = yaml()
        break
      }
      case 'toml':
        // No built-in CodeMirror TOML support; fall through to plain text
        return null
      default:
        return null
    }
  } catch {
    return null
  }

  if (extension) {
    languageCache.set(lang, extension)
  }
  return extension
}

