/**
 * Tools the agent may call.
 *
 * All of them are confined to the workspace root. The agent chooses the paths
 * and everything it reads is sent to a model API, so an unscoped read tool is
 * an exfiltration path (`~/.ssh/id_rsa`, `.env`, credentials outside the
 * project). Confinement is enforced here rather than trusted to the prompt.
 *
 * `write_file` and `run_command` additionally require the user's approval per
 * call. That gate lives inside the tool rather than in the SDK's policy table,
 * so it cannot be turned off by configuration, cannot drift out of sync with a
 * renamed tool, and a new dangerous tool has to opt in explicitly by asking for
 * it.
 */
import { createTool } from '@cline/sdk'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { runCommand } from './run-command'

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

/** Raised when the user declines, or when nobody answers in time. */
export class ToolNotApprovedError extends Error {
  constructor(toolName: string) {
    super(`the user did not approve ${toolName}`)
    this.name = 'ToolNotApprovedError'
  }
}

/**
 * Asks before running. Reads are confined and reversible so they go unattended;
 * anything that changes the user's machine passes through here.
 */
export type RequestApproval = (toolName: string, input: unknown) => Promise<boolean>

/** Approves everything — for tests and for read-only tool sets. */
const APPROVE_ALL: RequestApproval = async () => true

export function createWorkspaceTools(
  workspaceRoot: string,
  requestApproval: RequestApproval = APPROVE_ALL
) {
  /** Wrap a tool's `execute` so it cannot run without an approval. */
  const gated = <TInput,>(
    toolName: string,
    execute: (input: TInput) => Promise<unknown>
  ) => async (input: TInput): Promise<unknown> => {
    if (!(await requestApproval(toolName, input))) {
      throw new ToolNotApprovedError(toolName)
    }
    return execute(input)
  }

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

  const writeFileTool = createTool({
    name: 'write_file',
    description:
      'Write a UTF-8 text file in the workspace, creating or replacing it. Paths are relative to the workspace root. Requires the user to approve each call.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path relative to the workspace root.' },
        content: { type: 'string', description: 'Full new contents of the file.' }
      },
      required: ['path', 'content']
    },
    execute: gated('write_file', async (input: { path: string; content: string }) => {
      const target = resolveInsideWorkspace(workspaceRoot, input.path)
      // Parent directories are created because the agent often writes a new
      // file into a directory it also just decided to add.
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, input.content, 'utf8')
      return { path: input.path, bytesWritten: Buffer.byteLength(input.content, 'utf8') }
    })
  })

  const runCommandTool = createTool({
    name: 'run_command',
    description:
      'Run a shell command in the workspace root and return its exit code and output. Requires the user to approve each call.',
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The shell command to run.' }
      },
      required: ['command']
    },
    execute: gated('run_command', async (input: { command: string }) => {
      const result = await runCommand(input.command, workspaceRoot)
      if (result.timedOut) {
        // Reported as a result, not thrown: the partial output is often the
        // most useful thing the agent gets.
        return { ...result, note: 'the command was killed after exceeding its time limit' }
      }
      return result
    })
  })

  return [readFileTool, listDirectoryTool, writeFileTool, runCommandTool]
}
