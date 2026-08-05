/**
 * Path string helpers.
 *
 * Plain string work, deliberately not in any feature's store: the filer needed
 * them first, but so does anything that shows or names a path.
 */

export function normalizePath(p: string): string {
  const normalized = p.replace(/\\/g, '/')
  // Keep root ('/' or drive root like 'C:/') intact, otherwise strip trailing slash
  if (normalized.length > 1 && normalized.endsWith('/') && !/^[A-Za-z]:\/$/.test(normalized)) {
    return normalized.slice(0, -1)
  }
  return normalized
}

export function getParentPath(path: string): string | null {
  const normalized = normalizePath(path)
  if (normalized === '/' || /^[A-Za-z]:\/?$/.test(normalized)) return null
  const lastSlash = normalized.lastIndexOf('/')
  if (lastSlash < 0) return null
  if (lastSlash === 0) return '/'
  const parent = normalized.slice(0, lastSlash)
  // 'C:' -> 'C:/'
  if (/^[A-Za-z]:$/.test(parent)) return `${parent}/`
  return parent
}

/** Trailing path segment, e.g. '/a/b' -> 'b'. Returns '/' for a root path. */
export function basename(path: string): string {
  return normalizePath(path).split('/').filter(Boolean).pop() ?? '/'
}
