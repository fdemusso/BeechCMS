import { describe, expect, it } from 'vitest'
import { findDirectSources } from '../../check-determinism.mjs'

describe('findDirectSources', () => {
  it.each([
    ['const now = Math.floor(Date.now() / 1000)', 'Date.now'],
    ['const options = { now: Date.now }', 'Date.now'],
    ['const today = new Date()', 'new Date()'],
    ['const today = new Date', 'new Date()'],
    ['const label = Date()', 'Date()'],
    ['const id = crypto.randomUUID()', 'randomUUID'],
    ['const id = globalThis.crypto.randomUUID()', 'randomUUID'],
    ["import { randomUUID as uuid } from 'node:crypto'", 'randomUUID'],
  ])('reports %s', (source, use) => {
    expect(findDirectSources(source)).toEqual([{ line: 1, use }])
  })

  it.each([
    ['a comment', '// never call Date.now() here\n/** or new Date() */'],
    ['a string', "const message = 'Date.now() is forbidden'"],
    ['a conversion of a known instant', 'const iso = new Date(clock.now()).toISOString()'],
    ['an injected clock', 'const now = clock.now()'],
    ['an injected id generator', 'const id = idGenerator.uuid()'],
    ['another object with a now method', 'const now = UpdateDate.now()'],
  ])('ignores %s', (_case, source) => {
    expect(findDirectSources(source)).toEqual([])
  })

  it('points at the line of each use', () => {
    const source = 'const a = 1\nconst b = Date.now()\n\nconst c = new Date()\n'

    expect(findDirectSources(source)).toEqual([
      { line: 2, use: 'Date.now' },
      { line: 4, use: 'new Date()' },
    ])
  })
})
