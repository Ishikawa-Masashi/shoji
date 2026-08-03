/**
 * Running shell commands for the agent.
 *
 * Deliberately a child process rather than the app's interactive PTY. Driving
 * the PTY would mean recovering a command's boundary and exit status out of a
 * stream that also carries prompts, ANSI colour and whatever the user types,
 * and the app's exit-code tracking depends on OSC 133 shell-integration markers
 * the user's shell may not emit. A child process gives an exact exit code and
 * clean stdout/stderr, which is what a model can actually reason about.
 *
 * The cost is that these runs do not appear in the terminal dock; the chat
 * shows them instead.
 *
 * Uses `node:child_process` rather than `Bun.spawn` so the same code runs under
 * the Node-based test runner as it does in the Bun sidecar.
 */
import { spawn } from 'node:child_process'

/** A runaway command must not hold the agent — and the user — indefinitely. */
export const COMMAND_TIMEOUT_MS = 2 * 60 * 1000

/** Output beyond this is truncated: the tail is what usually carries the error. */
export const MAX_OUTPUT_CHARS = 32 * 1024

export interface CommandResult {
  exitCode: number
  stdout: string
  stderr: string
  /** True when output was cut; the model should be told rather than misled. */
  truncated: boolean
  timedOut: boolean
}

function tail(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_OUTPUT_CHARS) return { text, truncated: false }
  return { text: text.slice(-MAX_OUTPUT_CHARS), truncated: true }
}

/**
 * Run `command` through the user's shell, in `cwd`.
 *
 * A shell is used on purpose: pipes and redirection are most of what makes the
 * tool useful, and the call is gated on the user approving the exact string.
 */
export function runCommand(command: string, cwd: string): Promise<CommandResult> {
  const shell = process.env.SHELL || '/bin/sh'

  return new Promise<CommandResult>((resolve, reject) => {
    const child = spawn(shell, ['-lc', command], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe']
    })

    // Trimmed as it arrives, not at the end: a runaway command can emit
    // gigabytes before the timeout fires, and buffering all of it would hold
    // that in the sidecar's memory.
    let stdout = ''
    let stderr = ''
    let stdoutTruncated = false
    let stderrTruncated = false
    let timedOut = false

    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, COMMAND_TIMEOUT_MS)

    child.stdout.on('data', (chunk: Buffer) => {
      const next = tail(stdout + chunk.toString('utf8'))
      stdout = next.text
      stdoutTruncated ||= next.truncated
    })
    child.stderr.on('data', (chunk: Buffer) => {
      const next = tail(stderr + chunk.toString('utf8'))
      stderr = next.text
      stderrTruncated ||= next.truncated
    })

    child.on('error', (cause) => {
      clearTimeout(timer)
      reject(cause)
    })

    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({
        // A killed process reports no code; the agent still needs a number.
        exitCode: code ?? (timedOut ? 124 : 1),
        stdout,
        stderr,
        truncated: stdoutTruncated || stderrTruncated,
        timedOut
      })
    })
  })
}
