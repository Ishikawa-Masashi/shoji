import { describe, it, expect } from 'vitest'
import {
  commitSubject,
  directoryName,
  fileName,
  formatCommitAge,
  formatHead,
  laneColor,
  shortId,
  statusLetter,
  GRAPH_COLORS
} from './git-format'

describe('statusLetter', () => {
  it('maps each change to its git short letter', () => {
    expect(statusLetter('added')).toBe('A')
    expect(statusLetter('modified')).toBe('M')
    expect(statusLetter('deleted')).toBe('D')
    expect(statusLetter('renamed')).toBe('R')
    expect(statusLetter('unknown')).toBe('?')
  })
})

describe('path helpers', () => {
  it('splits a path into name and directory', () => {
    expect(fileName('src/components/a.ts')).toBe('a.ts')
    expect(directoryName('src/components/a.ts')).toBe('src/components')
  })

  it('reports no directory for a top-level file', () => {
    expect(fileName('README.md')).toBe('README.md')
    expect(directoryName('README.md')).toBe('')
  })
})

describe('formatHead', () => {
  const head = { branch: 'main', detached: false, upstream: null, ahead: 0, behind: 0 }

  it('shows the branch alone when in sync', () => {
    expect(formatHead(head)).toBe('main')
  })

  it('appends ahead and behind counts', () => {
    expect(formatHead({ ...head, ahead: 2 })).toBe('main ↑2')
    expect(formatHead({ ...head, behind: 3 })).toBe('main ↓3')
    expect(formatHead({ ...head, ahead: 2, behind: 3 })).toBe('main ↑2 ↓3')
  })
})

describe('commit helpers', () => {
  it('abbreviates the commit id the way git does', () => {
    expect(shortId('0123456789abcdef')).toBe('0123456')
  })

  it('takes the subject line of a message', () => {
    expect(commitSubject('subject\n\nbody text')).toBe('subject')
    expect(commitSubject('only a subject')).toBe('only a subject')
  })
})

describe('formatCommitAge', () => {
  const now = 1_700_000_000_000

  it('describes recent commits in relative units', () => {
    expect(formatCommitAge('1699999990', now)).toBe('now')
    expect(formatCommitAge('1699999000', now)).toBe('16m')
    expect(formatCommitAge('1699990000', now)).toBe('2h')
    expect(formatCommitAge('1699800000', now)).toBe('2d')
  })

  it('falls back to a date beyond a month', () => {
    const old = formatCommitAge('1690000000', now)
    expect(old).not.toMatch(/^\d+[mhd]$/)
    expect(old.length).toBeGreaterThan(0)
  })

  it('returns nothing for an unparseable timestamp', () => {
    expect(formatCommitAge('not-a-number', now)).toBe('')
  })
})

describe('laneColor', () => {
  it('cycles through the palette so any lane index has a color', () => {
    expect(laneColor(0)).toBe(GRAPH_COLORS[0])
    expect(laneColor(GRAPH_COLORS.length)).toBe(GRAPH_COLORS[0])
    expect(laneColor(GRAPH_COLORS.length + 2)).toBe(GRAPH_COLORS[2])
  })
})
