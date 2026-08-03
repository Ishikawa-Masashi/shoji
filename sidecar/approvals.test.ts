import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApprovalRegistry } from './approvals'

/**
 * These are the rules that keep `write_file` from running unattended, so each
 * path that can settle a request is pinned: the user, the timeout, and a
 * cancelled run.
 */
describe('createApprovalRegistry', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('resolves true only when the request is approved', async () => {
    const registry = createApprovalRegistry()
    const request = registry.request('call-1')

    registry.settle('call-1', true)

    await expect(request).resolves.toBe(true)
  })

  it('resolves false when declined', async () => {
    const registry = createApprovalRegistry()
    const request = registry.request('call-1')

    registry.settle('call-1', false)

    await expect(request).resolves.toBe(false)
  })

  it('refuses rather than approves when nobody answers in time', async () => {
    const registry = createApprovalRegistry({ timeoutMs: 1000 })
    const request = registry.request('call-1')

    vi.advanceTimersByTime(1000)

    // Leaving a chat unattended must not become a way to get a write through
    await expect(request).resolves.toBe(false)
  })

  it('keeps waiting while the timeout has not elapsed', async () => {
    const registry = createApprovalRegistry({ timeoutMs: 1000 })
    registry.request('call-1')

    vi.advanceTimersByTime(999)

    expect(registry.pendingCount).toBe(1)
  })

  it('refuses everything still parked when the run is cancelled', async () => {
    const registry = createApprovalRegistry()
    const first = registry.request('call-1')
    const second = registry.request('call-2')

    registry.refuseAll()

    await expect(first).resolves.toBe(false)
    await expect(second).resolves.toBe(false)
    expect(registry.pendingCount).toBe(0)
  })

  it('ignores an id it never parked', () => {
    const registry = createApprovalRegistry()

    expect(() => registry.settle('never-seen', true)).not.toThrow()
  })

  it('ignores a second answer for the same call', async () => {
    const onSettled = vi.fn()
    const registry = createApprovalRegistry({ onSettled })
    const request = registry.request('call-1')

    registry.settle('call-1', false)
    registry.settle('call-1', true)

    await expect(request).resolves.toBe(false)
    expect(onSettled).toHaveBeenCalledTimes(1)
  })

  it('stops the timeout once answered, so nothing settles twice', async () => {
    const onSettled = vi.fn()
    const registry = createApprovalRegistry({ onSettled, timeoutMs: 1000 })
    registry.request('call-1')

    registry.settle('call-1', true)
    vi.advanceTimersByTime(5000)

    expect(onSettled).toHaveBeenCalledTimes(1)
    expect(onSettled).toHaveBeenCalledWith('call-1', true)
  })

  it('reports how it settled, whoever settled it', () => {
    const onSettled = vi.fn()
    const registry = createApprovalRegistry({ onSettled, timeoutMs: 1000 })
    registry.request('call-1')

    vi.advanceTimersByTime(1000)

    expect(onSettled).toHaveBeenCalledWith('call-1', false)
  })
})
