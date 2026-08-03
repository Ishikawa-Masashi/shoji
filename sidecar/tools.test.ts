import { describe, expect, it } from 'vitest'
import { PathOutsideWorkspaceError, resolveInsideWorkspace } from './tools'

/**
 * The agent picks the paths it reads and everything it reads goes to a model
 * API, so confinement is the security boundary of the read tools. Pinned here
 * rather than trusted to the system prompt.
 */
describe('resolveInsideWorkspace', () => {
  const root = '/workspace/project'

  it('resolves a relative path against the workspace root', () => {
    expect(resolveInsideWorkspace(root, 'src/index.ts')).toBe('/workspace/project/src/index.ts')
  })

  it('accepts an absolute path that is already inside', () => {
    expect(resolveInsideWorkspace(root, '/workspace/project/README.md')).toBe(
      '/workspace/project/README.md'
    )
  })

  it('treats the root itself as inside', () => {
    expect(resolveInsideWorkspace(root, '.')).toBe(root)
  })

  it('rejects climbing out with ..', () => {
    expect(() => resolveInsideWorkspace(root, '../secrets.txt')).toThrow(
      PathOutsideWorkspaceError
    )
  })

  it('rejects a traversal buried mid-path', () => {
    expect(() => resolveInsideWorkspace(root, 'src/../../../etc/passwd')).toThrow(
      PathOutsideWorkspaceError
    )
  })

  it('rejects an absolute path elsewhere on disk', () => {
    expect(() => resolveInsideWorkspace(root, '/Users/someone/.ssh/id_rsa')).toThrow(
      PathOutsideWorkspaceError
    )
  })

  it('rejects a sibling directory that merely shares a prefix', () => {
    // A naive startsWith check would let `/workspace/project-secrets` through
    expect(() => resolveInsideWorkspace(root, '/workspace/project-secrets/key')).toThrow(
      PathOutsideWorkspaceError
    )
  })
})
