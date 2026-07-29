import { laneColor } from './git-format'
import type { GitGraphLine } from '@shared/types/git.types'

/** Horizontal distance between lanes, in px. */
export const LANE_WIDTH = 10
/** Height of one commit row, in px — the graph cell matches it exactly. */
export const ROW_HEIGHT = 22
const DOT_RADIUS = 3

interface GitCommitGraphProps {
  /** Column this commit sits in. */
  lane: number
  /** Segments connecting this row to the ones above and below. */
  lines: GitGraphLine[]
  /** Lane count across the whole history, so every row is the same width. */
  laneCount: number
}

function laneX(lane: number): number {
  return lane * LANE_WIDTH + LANE_WIDTH / 2
}

/**
 * The graph cell drawn beside one commit row. Each segment covers half the row:
 * `upper` ones run from the top edge to the dot, the rest from the dot down.
 */
export function GitCommitGraph({
  lane,
  lines,
  laneCount
}: GitCommitGraphProps): React.JSX.Element {
  const width = Math.max(1, laneCount) * LANE_WIDTH
  const middle = ROW_HEIGHT / 2

  return (
    <svg
      width={width}
      height={ROW_HEIGHT}
      className="shrink-0"
      aria-hidden="true"
      focusable="false"
    >
      {lines.map((line, index) => (
        <path
          key={index}
          d={
            line.upper
              ? `M ${laneX(line.from)} 0 L ${laneX(line.to)} ${middle}`
              : `M ${laneX(line.from)} ${middle} L ${laneX(line.to)} ${ROW_HEIGHT}`
          }
          stroke={laneColor(line.color)}
          strokeWidth={1.5}
          fill="none"
        />
      ))}
      <circle
        cx={laneX(lane)}
        cy={middle}
        r={DOT_RADIUS}
        fill={laneColor(lines[0]?.color ?? 0)}
      />
    </svg>
  )
}
