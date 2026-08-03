/**
 * Tools the agent may call.
 *
 * Both are read-only and confined to the workspace root. The agent chooses what
 * to read and everything it reads is sent to a model API, so an unscoped read
 * tool is an exfiltration path (`~/.ssh/id_rsa`, `.env`, credentials outside the
 * project). Confinement is enforced here rather than trusted to the prompt.
 */
import { createTool } from '@cline/sdk'
import { readdir, readFile, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'

/** Large files blow the context window and the bill; refuse rather than truncate silently. */
const MAX_FILE_BYTES = 256 * 1024

/** Keeps a listing from flooding the context on directories like node_modules. */
const MAX_ENTRIES = 500

export class PathOutsideWorkspaceError extends Error {
  constructor(path: string) {
    super(`path is outside the workspace: ${path}`)
    this.name = 'PathOutsideWorkspaceError'
  }
}

/**
 * Resolve `candidate` within `root`, rejecting anything that escapes it.
 * Exported for tests: this is the boundary worth pinning down.
 */
export function resolveInsideWorkspace(root: string, candidate: string): string {
  const absolute = isAbsolute(candidate) ? candidate : resolve(root, candidate)
  const rootResolved = resolve(root)
  const fromRoot = relative(rootResolved, resolve(absolute))
  // `..` means it climbed out; an absolute result means a different volume.
  if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
    throw new PathOutsideWorkspaceError(candidate)
  }
  return resolve(absolute)
}

export function createWorkspaceTools(workspaceRoot: string) {
  const readFileTool = createTool({
    name: 'read_file',
    description:
      'Read a UTF-8 text file from the workspace. Paths are relative to the workspace root.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path relative to the workspace root.' }
      },
      required: ['path']
    },
    execute: async (input: { path: string }) => {
      const target = resolveInsideWorkspace(workspaceRoot, input.path)
      const info = await stat(target)
      if (info.isDirectory()) {
        throw new Error(`${input.path} is a directory; use list_directory`)
      }
      if (info.size > MAX_FILE_BYTES) {
        throw new Error(
          `${input.path} is ${info.size} bytes, over the ${MAX_FILE_BYTES} byte limit`
        )
      }
      return { path: input.path, content: await readFile(target, 'utf8') }
    }
  })

  const listDirectoryTool = createTool({
    name: 'list_directory',
    description:
      'List the entries of a workspace directory. Paths are relative to the workspace root.',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path relative to the workspace root. Defaults to the root.'
        }
      }
    },
    execute: async (input: { path?: string }) => {
      const target = resolveInsideWorkspace(workspaceRoot, input.path ?? '.')
      const entries = await readdir(target, { withFileTypes: true })
      const listed = entries.slice(0, MAX_ENTRIES).map((entry) => ({
        name: entry.name,
        type: entry.isDirectory() ? ('directory' as const) : ('file' as const)
      }))
      return {
        path: input.path ?? '.',
        entries: listed,
        truncated: entries.length > MAX_ENTRIES
      }
    }
  })

  return [readFileTool, listDirectoryTool]
}
