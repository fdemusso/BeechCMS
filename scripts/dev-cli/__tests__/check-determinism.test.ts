import { describe, expect, it } from 'vitest'
import { findClockReads } from '../../check-clock-reads.mjs'

describe('findClockReads', () => {
  it.each([
    ['const now = Math.floor(Date.now() / 1000)', 'Date.now'],
    ['const options = { now: Date.now }', 'Date.now'],
    ['const today = new Date()', 'new Date()'],
    ['const today = new Date', 'new Date()'],
    ['const label = Date()', 'Date()'],
  ])('reports %s', (source, read) => {
    expect(findClockReads(source)).toEqual([{ line: 1, read }])
  })

  it.each([
    ['a comment', '// never call Date.now() here\n/** or new Date() */'],
    ['a string', "const message = 'Date.now() is forbidden'"],
    ['a conversion of a known instant', 'const iso = new Date(clock.now()).toISOString()'],
    ['an injected clock', 'const now = clock.now()'],
    ['another object with a now method', 'const now = UpdateDate.now()'],
  ])('ignores %s', (_case, source) => {
    expect(findClockReads(source)).toEqual([])
  })

  it('points at the line of each read', () => {
    const source = 'const a = 1\nconst b = Date.now()\n\nconst c = new Date()\n'

    expect(findClockReads(source)).toEqual([
      { line: 2, read: 'Date.now' },
      { line: 4, read: 'new Date()' },
    ])
  })
})
