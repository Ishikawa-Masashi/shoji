import { describe, it, expect } from 'vitest'
import { findNeighbor } from './spatial-navigation'
import type { NavCandidate } from './spatial-navigation'

/** A 100x100 tile whose top-left corner is at (x, y). */
function tile(id: string, x: number, y: number): NavCandidate {
  return { id, rect: { left: x, top: y, right: x + 100, bottom: y + 100 } }
}

const origin = { left: 200, top: 0, right: 300, bottom: 100 }

describe('findNeighbor', () => {
  it('returns null when nothing lies in the requested direction', () => {
    expect(findNeighbor(origin, [tile('right', 400, 0)], 'left')).toBeNull()
  })

  it('picks the nearest candidate in the direction of travel', () => {
    const candidates = [tile('far', 0, 0), tile('near', 100, 0)]
    expect(findNeighbor(origin, candidates, 'left')).toBe('near')
  })

  it('prefers a candidate that overlaps perpendicularly over a nearer one that does not', () => {
    const candidates = [
      tile('beside', 0, 0), // shares the origin's rows, but further away
      tile('above', 100, -300) // closer horizontally, no shared row
    ]
    expect(findNeighbor(origin, candidates, 'left')).toBe('beside')
  })

  it('falls back to non-overlapping candidates when none overlaps', () => {
    expect(findNeighbor(origin, [tile('above', 100, -300)], 'left')).toBe('above')
  })

  it('treats a flush edge as being in the direction of travel', () => {
    expect(findNeighbor(origin, [tile('flush', 100, 0)], 'left')).toBe('flush')
  })

  it('breaks ties by id so registration order cannot change the result', () => {
    const candidates = [tile('zulu', 100, 0), tile('alpha', 100, 0)]
    expect(findNeighbor(origin, candidates, 'left')).toBe('alpha')
  })

  it('navigates downwards', () => {
    const candidates = [tile('below', 200, 100), tile('above', 200, -100)]
    expect(findNeighbor(origin, candidates, 'down')).toBe('below')
  })

  it('navigates upwards', () => {
    const candidates = [tile('below', 200, 100), tile('above', 200, -100)]
    expect(findNeighbor(origin, candidates, 'up')).toBe('above')
  })

  it('navigates rightwards', () => {
    expect(findNeighbor(origin, [tile('right', 300, 0)], 'right')).toBe('right')
  })

  it('returns null for an empty candidate list', () => {
    expect(findNeighbor(origin, [], 'down')).toBeNull()
  })

  it('can return a zero-extent origin as its own neighbour, which is why callers must exclude it', () => {
    // Documents the precondition rather than endorsing the result: a collapsed
    // region reports a zero extent, and its gap against itself is 0, which the
    // edge tolerance admits.
    const collapsed = { left: 200, top: 0, right: 200, bottom: 100 }
    expect(findNeighbor(collapsed, [{ id: 'self', rect: collapsed }], 'left')).toBe('self')
  })

  // MISALIGNMENT_WEIGHT only ever matters among candidates that are already
  // tied (or nearly tied) on distance — every case above either has a single
  // clear winner on gap alone, or gets pruned by the overlap filter before
  // alignment is scored, so the weight never affects an outcome. A weight
  // that is too low and one that is too high are wrong in opposite
  // directions, so pinning it needs two scenarios: one where the candidates
  // are equidistant (only alignment can break the tie), and one where a
  // closer-but-slightly-off-axis candidate should still beat a
  // farther-but-perfectly-aligned one.
  it('with two candidates the same distance away, prefers the one whose centre lines up over the merely closer-by-tiebreak one', () => {
    const candidates = [
      // Perfectly aligned with the origin's centre (misalignment 0).
      tile('zulu-fully-aligned', 200, -150), // bottom = -50, same gap as below
      // Same distance away (bottom = -50 too), but offset sideways.
      { id: 'alpha-partially-aligned', rect: { left: 280, top: -150, right: 380, bottom: -50 } }
    ]

    // If MISALIGNMENT_WEIGHT were 0, both candidates would score identically
    // (gap is equal and alignment would stop mattering) and the id tie-break
    // would pick 'alpha-partially-aligned' — alphabetically first — instead
    // of the one actually lined up with the origin.
    expect(findNeighbor(origin, candidates, 'up')).toBe('zulu-fully-aligned')
  })

  it('with a closer but slightly off-axis candidate and a farther but dead-on-axis one, still prefers the closer candidate', () => {
    const candidates = [
      // Closer (gap 10) but its centre sits 10px off the origin's.
      { id: 'near-but-off-axis', rect: { left: 210, top: -110, right: 310, bottom: -10 } },
      // Farther (gap 40) but perfectly centred on the origin.
      { id: 'far-but-aligned', rect: { left: 200, top: -140, right: 300, bottom: -40 } }
    ]

    // If MISALIGNMENT_WEIGHT were large (e.g. 1000), the 10px offset on the
    // near candidate would swamp its 30px distance advantage and hand the
    // win to the farther, merely-aligned candidate instead.
    expect(findNeighbor(origin, candidates, 'up')).toBe('near-but-off-axis')
  })

  it('treats an edge a fraction of a pixel past the origin as still being in the direction of travel', () => {
    // Real flex layouts leave sub-pixel gaps (or overlaps) between regions
    // that sit flush against each other once borders and fractional sizes
    // are applied. EDGE_TOLERANCE exists to absorb exactly this: a gap of
    // -0.5 is behind the origin's edge, but only by less than a pixel.
    const candidate = { id: 'sub-pixel-gap', rect: { left: 299.5, top: 0, right: 399.5, bottom: 100 } }

    // With EDGE_TOLERANCE at 0 this candidate's gap (-0.5) would fail the
    // `>= -EDGE_TOLERANCE` check and findNeighbor would return null instead.
    expect(findNeighbor(origin, [candidate], 'right')).toBe('sub-pixel-gap')
  })
})
