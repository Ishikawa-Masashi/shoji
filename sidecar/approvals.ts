/**
 * Bookkeeping for tool calls parked on the user.
 *
 * Kept apart from `chat.ts` so the rules that matter — refuse on timeout,
 * refuse on abort, ignore unknown ids — can be tested without credentials or a
 * live model.
 */

/** Refuse after this long: a chat nobody is watching must not hold a run open. */
export const DEFAULT_APPROVAL_TIMEOUT_MS = 5 * 60 * 1000

export interface ApprovalRegistry {
  /**
   * Park a tool call. Resolves `true` only when someone approves it before the
   * timeout; every other path resolves `false`.
   */
  request: (toolCallId: string) => Promise<boolean>
  /** Answer a parked call. Unknown ids are ignored. */
  settle: (toolCallId: string, approved: boolean) => void
  /** Refuse everything still waiting, e.g. because the run was cancelled. */
  refuseAll: () => void
  readonly pendingCount: number
}

export interface ApprovalRegistryOptions {
  /** Called whenever a request settles, however it settled. */
  onSettled?: (toolCallId: string, approved: boolean) => void
  timeoutMs?: number
}

export function createApprovalRegistry(
  options: ApprovalRegistryOptions = {}
): ApprovalRegistry {
  const timeoutMs = options.timeoutMs ?? DEFAULT_APPROVAL_TIMEOUT_MS
  const pending = new Map<
    string,
    { resolve: (approved: boolean) => void; timer: ReturnType<typeof setTimeout> }
  >()

  function settle(toolCallId: string, approved: boolean): void {
    const entry = pending.get(toolCallId)
    if (!entry) return
    pending.delete(toolCallId)
    clearTimeout(entry.timer)
    entry.resolve(approved)
    options.onSettled?.(toolCallId, approved)
  }

  return {
    get pendingCount(): number {
      return pending.size
    },

    request(toolCallId: string): Promise<boolean> {
      return new Promise<boolean>((resolve) => {
        // Refuse, never approve, on timeout: leaving a chat unattended must not
        // become a way to get a write through.
        const timer = setTimeout(() => settle(toolCallId, false), timeoutMs)
        pending.set(toolCallId, { resolve, timer })
      })
    },

    settle,

    refuseAll(): void {
      for (const toolCallId of [...pending.keys()]) settle(toolCallId, false)
    }
  }
}
