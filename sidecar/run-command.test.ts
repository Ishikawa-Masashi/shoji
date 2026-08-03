import { describe, expect, it } from 'vitest'
import { MAX_OUTPUT_CHARS, runCommand } from './run-command'

/**
 * These run real child processes: the point of the tool is the exit code and
 * output a model gets to reason about, and mocking the spawn would test
 * nothing.
 */
describe('runCommand', () => {
  const cwd = process.cwd()

  it('returns stdout and a zero exit code for a command that succeeds', async () => {
    const result = await runCommand('echo hello', cwd)

    expect(result.exitCode).toBe(0)
    expect(result.stdout.trim()).toBe('hello')
    expect(result.timedOut).toBe(false)
  })

  it('reports a non-zero exit code rather than throwing', async () => {
    const result = await runCommand('exit 3', cwd)

    // The agent needs to see the failure, not have it raised out from under it
    expect(result.exitCode).toBe(3)
  })

  it('keeps stderr separate from stdout', async () => {
    const result = await runCommand('echo out; echo err >&2', cwd)

    expect(result.stdout.trim()).toBe('out')
    expect(result.stderr.trim()).toBe('err')
  })

  it('runs in the directory it is given', async () => {
    const result = await runCommand('pwd', '/tmp')

    // macOS reports /tmp as a symlink to /private/tmp
    expect(result.stdout.trim()).toMatch(/\/tmp$/)
  })

  it('supports pipes, which is most of why a shell is used', async () => {
    const result = await runCommand('printf "b\\na\\n" | sort | head -1', cwd)

    expect(result.stdout.trim()).toBe('a')
  })

  it('truncates flooding output and says so', async () => {
    const result = await runCommand(`yes hello | head -c ${MAX_OUTPUT_CHARS * 2}`, cwd)

    expect(result.truncated).toBe(true)
    expect(result.stdout.length).toBeLessThanOrEqual(MAX_OUTPUT_CHARS)
  })

  it('keeps the tail when truncating, where errors usually are', async () => {
    const filler = MAX_OUTPUT_CHARS + 100
    const result = await runCommand(`head -c ${filler} /dev/zero | tr "\\0" "x"; echo LAST`, cwd)

    expect(result.truncated).toBe(true)
    expect(result.stdout.trimEnd().endsWith('LAST')).toBe(true)
  })
})
