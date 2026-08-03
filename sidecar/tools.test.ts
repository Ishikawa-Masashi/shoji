import { describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  PathOutsideWorkspaceError,
  ToolNotApprovedError,
  createWorkspaceTools,
  resolveInsideWorkspace
} from './tools'

/**
 * The agent picks the paths it reads and everything it reads goes to a model
 * API, so confinement is the security boundary of the read tools. Pinned here
 * rather than trusted to the system prompt.
 */
/**
 * The gate lives inside the tool so no configuration can remove it. These pin
 * that: a declined call must not touch the disk.
 */
describe('tool approval gate', () => {
  async function workspace(): Promise<string> {
    return mkdtemp(join(tmpdir(), 'termul-tools-'))
  }

  function toolsFor(root: string, approve: boolean) {
    const requestApproval = vi.fn(async () => approve)
    const tools = createWorkspaceTools(root, requestApproval)
    // The SDK hands `execute` a context these tools do not use; tests call them
    // with the input alone.
    const run = (name: string, input: unknown): Promise<unknown> => {
      const tool = tools.find((candidate) => candidate.name === name)
      if (!tool) throw new Error(`no tool named ${name}`)
      return Promise.resolve(
        (tool.execute as (input: unknown) => unknown)(input)
      ) as Promise<unknown>
    }
    return { run, requestApproval }
  }

  it('writes only after the call is approved', async () => {
    const root = await workspace()
    const { run, requestApproval } = toolsFor(root, true)

    await run('write_file', { path: 'note.md', content: 'approved' })

    expect(requestApproval).toHaveBeenCalledWith('write_file', {
      path: 'note.md',
      content: 'approved'
    })
    await expect(readFile(join(root, 'note.md'), 'utf8')).resolves.toBe('approved')
  })

  it('leaves the disk untouched when the write is declined', async () => {
    const root = await workspace()
    const { run } = toolsFor(root, false)

    await expect(
      run('write_file', { path: 'note.md', content: 'declined' })
    ).rejects.toThrow(ToolNotApprovedError)

    await expect(readFile(join(root, 'note.md'), 'utf8')).rejects.toThrow()
  })

  it('does not run a command that was declined', async () => {
    const root = await workspace()
    const { run } = toolsFor(root, false)

    await expect(
      run('run_command', { command: `touch ${join(root, 'ran.txt')}` })
    ).rejects.toThrow(ToolNotApprovedError)

    await expect(readFile(join(root, 'ran.txt'), 'utf8')).rejects.toThrow()
  })

  it('never asks for the read-only tools', async () => {
    const root = await workspace()
    const { run, requestApproval } = toolsFor(root, false)

    await run('list_directory', { path: '.' })

    expect(requestApproval).not.toHaveBeenCalled()
  })
})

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
