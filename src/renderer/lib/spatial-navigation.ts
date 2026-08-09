export type NavDirection = 'left' | 'right' | 'up' | 'down'

/** The parts of a DOMRect this module needs, as plain data so it can be tested without a DOM. */
export interface NavRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface NavCandidate {
  id: string
  rect: NavRect
}

/**
 * Regions that sit flush against each other still end up a fraction of a pixel
 * apart (or overlapping) once borders and fractional layout sizes are applied,
 * so "is it ahead of me" is asked with a tolerance rather than exactly.
 */
const EDGE_TOLERANCE = 2

/** How much a perpendicular offset counts against an otherwise close candidate. */
const MISALIGNMENT_WEIGHT = 0.25

interface Axis {
  /** Distance from `from` to `rect` along the direction of travel. Negative means behind. */
  gap: (from: NavRect, rect: NavRect) => number
  /** How much the two rects share on the axis perpendicular to travel. */
  overlap: (from: NavRect, rect: NavRect) => number
  /** Distance between the two centres on the axis perpendicular to travel. */
  misalignment: (from: NavRect, rect: NavRect) => number
}

const horizontalOverlap = (from: NavRect, rect: NavRect): number =>
  Math.min(from.bottom, rect.bottom) - Math.max(from.top, rect.top)

const horizontalMisalignment = (from: NavRect, rect: NavRect): number =>
  Math.abs((from.top + from.bottom) / 2 - (rect.top + rect.bottom) / 2)

const verticalOverlap = (from: NavRect, rect: NavRect): number =>
  Math.min(from.right, rect.right) - Math.max(from.left, rect.left)

const verticalMisalignment = (from: NavRect, rect: NavRect): number =>
  Math.abs((from.left + from.right) / 2 - (rect.left + rect.right) / 2)

const AXES: Record<NavDirection, Axis> = {
  left: {
    gap: (from, rect) => from.left - rect.right,
    overlap: horizontalOverlap,
    misalignment: horizontalMisalignment
  },
  right: {
    gap: (from, rect) => rect.left - from.right,
    overlap: horizontalOverlap,
    misalignment: horizontalMisalignment
  },
  up: {
    gap: (from, rect) => from.top - rect.bottom,
    overlap: verticalOverlap,
    misalignment: verticalMisalignment
  },
  down: {
    gap: (from, rect) => rect.top - from.bottom,
    overlap: verticalOverlap,
    misalignment: verticalMisalignment
  }
}

/**
 * The id of the candidate a move in `direction` should land on, or null when
 * there is nothing that way.
 *
 * Callers must exclude the origin from `candidates`. The gap test alone does
 * not reliably do it: a region that is mounted but collapsed reports a zero
 * extent, and a zero-width rect has `gap === 0` against itself, which passes
 * the `>= -EDGE_TOLERANCE` test and lets the origin come back as its own
 * neighbour.
 *
 * Rects are assumed well-formed (`right >= left`, `bottom >= top`), as every
 * DOMRect is.
 */
export function findNeighbor(
  from: NavRect,
  candidates: NavCandidate[],
  direction: NavDirection
): string | null {
  const axis = AXES[direction]

  const ahead = candidates.filter(
    (candidate) => axis.gap(from, candidate.rect) >= -EDGE_TOLERANCE
  )
  if (ahead.length === 0) return null

  // Something directly beside the origin beats something merely in the right
  // general direction, however much closer that one is.
  const aligned = ahead.filter((candidate) => axis.overlap(from, candidate.rect) > 0)
  const pool = aligned.length > 0 ? aligned : ahead

  let best: NavCandidate | null = null
  let bestScore = Number.POSITIVE_INFINITY

  for (const candidate of pool) {
    const score =
      Math.max(0, axis.gap(from, candidate.rect)) +
      MISALIGNMENT_WEIGHT * axis.misalignment(from, candidate.rect)

    // Ties resolve by id so the answer does not depend on registration order.
    if (score < bestScore || (score === bestScore && best !== null && candidate.id < best.id)) {
      best = candidate
      bestScore = score
    }
  }

  return best?.id ?? null
}
