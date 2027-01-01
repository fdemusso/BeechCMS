// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { Branch, BranchType, Seed } from '../types.js'
import { deserializeFromDb } from '../query/serialize.js'
import { generateRetypeBlockers } from './ddl.js'
import { retypeExpression } from './retype-conversion.js'
import { planCreateSeed, planRetypeBranch } from './seed-ddl.js'
import { readSqliteState } from './test-support/sqlite-state.js'

type Stored = string | number | bigint | null

const field = (type: BranchType, extra: Partial<Branch> = {}): Branch =>
  ({ id: 'br_02', alias: 'value', label: 'Value', type, policies: { search: false }, ...extra })

const seedOf = (branch: Branch): Seed => ({
  slug: 'samples',
  label: 'Samples',
  displayNameAlias: 'title',
  allowDrafts: true,
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }, branch],
})

/** A database with one entry and one draft per value, under ids that follow the order of `values`. */
function boot(seed: Seed, values: Stored[]): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  for (const statement of planCreateSeed(seed)) db.exec(statement)
  values.forEach((value, i) => {
    db.prepare('INSERT INTO content_samples (id, slug, value) VALUES (?, ?, ?)').run(`e${i}`, `e${i}`, value)
    db.prepare('INSERT INTO content_samples_drafts (entry_id, value) VALUES (?, ?)').run(`e${i}`, value)
  })
  return db
}

function blockersOf(db: DatabaseSync, seed: Seed, target: Branch) {
  return generateRetypeBlockers(seed, target, readSqliteState(db, seed)).flatMap(({ reason, table, sql }) =>
    (db.prepare(sql).all() as { id: string }[]).map(row => `${reason}:${table}:${row.id}`))
}

function retype(db: DatabaseSync, seed: Seed, target: Branch): void {
  db.exec('BEGIN')
  try {
    for (const statement of planRetypeBranch(seed, target, readSqliteState(db, seed))) db.exec(statement)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

const valuesIn = (db: DatabaseSync, table = 'content_samples') =>
  (db.prepare(`SELECT value FROM ${table} ORDER BY rowid`).all() as { value: Stored }[]).map(row => row.value)

const dateOnly = { format: 'date' as const }
const list = { multiple: true }

const KEPT: [Branch, Branch, Stored, unknown][] = [
  [field('number'), field('text'), 5, '5'],
  [field('number'), field('text'), 0.1, '0.1'],
  [field('number'), field('text'), 0.30000000000000004, '0.30000000000000004'],
  [field('number'), field('text'), -12.5, '-12.5'],
  [field('number'), field('text'), 1e300, '1e+300'],
  [field('boolean'), field('text'), 1, 'true'],
  [field('date'), field('text'), 1700000000, '2023-11-14T22:13:20.000Z'],
  [field('date', dateOnly), field('text', dateOnly), 1699920000, '2023-11-14'],
  [field('tags'), field('text'), '["a","b"]', '["a","b"]'],
  [field('richtext'), field('text'), '"5"', '5'],
  [field('text'), field('number'), '3.5', 3.5],
  [field('text'), field('number'), '-0', 0],
  [field('text'), field('number'), '1e3', 1000],
  [field('text'), field('number'), '0.30000000000000004', 0.30000000000000004],
  [field('text'), field('number'), '9007199254740991', 9007199254740991],
  [field('boolean'), field('number'), 1, 1],
  [field('text'), field('boolean'), 'true', true],
  [field('text'), field('boolean'), '0', false],
  [field('number'), field('boolean'), 1, true],
  [field('number'), field('date'), 1700000000, '2023-11-14T22:13:20.000Z'],
  [field('text'), field('date'), '2024-02-29', '2024-02-29T00:00:00.000Z'],
  [field('text'), field('date'), '2024-01-01T10:00:00+02:00', '2024-01-01T08:00:00.000Z'],
  [field('text'), field('date'), '2024-01-01T10:00', '2024-01-01T10:00:00.000Z'],
  [field('text'), field('date'), '2024-01-01T10:00:30.000-01:30', '2024-01-01T11:30:30.000Z'],
  [field('text'), field('richtext'), 'plain words', 'plain words'],
  [field('text'), field('richtext'), '5', '5'],
  [field('text'), field('richtext'), 'null', 'null'],
  [field('text'), field('richtext'), '{"type":"doc","content":[]}', { type: 'doc', content: [] }],
  [field('text'), field('json'), '{"a":1}', { a: 1 }],
  [field('tags'), field('json'), '["a"]', ['a']],
  [field('text'), field('tags'), 'news', ['news']],
  [field('json'), field('tags'), '["a","b"]', ['a', 'b']],
  [field('text'), field('file'), 'https://cdn.test/a.png', 'https://cdn.test/a.png'],
  [field('text'), field('file', list), 'https://cdn.test/a.png', ['https://cdn.test/a.png']],
]

const REFUSED: [Branch, Branch, Stored][] = [
  [field('number'), field('boolean'), 5],
  [field('number'), field('boolean'), -1],
  [field('text'), field('boolean'), '7'],
  [field('date'), field('boolean'), 1],
  [field('boolean'), field('date'), 1],
  [field('text'), field('number'), ''],
  [field('text'), field('number'), '42 apples'],
  [field('text'), field('number'), '007'],
  [field('text'), field('number'), '1e400'],
  [field('text'), field('number'), '1e-400'],
  [field('text'), field('number'), '9007199254740993'],
  [field('text'), field('number'), '12345678901234567890'],
  [field('text'), field('number'), '3.14159265358979323846'],
  [field('text'), field('date'), '99999999999999999999'],
  [field('text'), field('date'), '2024'],
  [field('text'), field('date'), '2024-02-31'],
  [field('text'), field('date'), '2024-01-01 and later'],
  [field('text'), field('date'), '2024-01-01T10:00 or so'],
  [field('text'), field('date'), '2024-01-01T10:00:00.250Z'],
  [field('text'), field('date', dateOnly), '2024-01-01T10:00:00Z'],
  [field('number'), field('date'), 1700000000000],
  [field('number'), field('date'), 1.5],
  [field('number'), field('date', dateOnly), 1700000000],
  [field('text'), field('json'), 'hello'],
  [field('number'), field('json'), 5],
  [field('text'), field('tags'), ''],
  [field('text'), field('tags'), 'a sentence that is far too long for a tag'],
  [field('json'), field('tags'), '{"a":1}'],
  [field('json'), field('tags'), '["a","a"]'],
  [field('json'), field('tags'), '["a",1]'],
  [field('json'), field('tags', { multiple: false }), '["a","b"]'],
  [field('text'), field('file'), 'not a url'],
  [field('json'), field('file', list), '["https://cdn.test/a.png","b"]'],
]

const name = (branch: Branch) => `${branch.type}${branch.format ? `(${branch.format})` : ''}${branch.multiple === undefined ? '' : `(multiple: ${branch.multiple})`}`

describe('retypeExpression — executed against SQLite', () => {
  it.each(KEPT.map(row => [name(row[0]), name(row[1]), row[2], row] as const))('%s to %s keeps %j, in the entry and in its draft', (_from, _to, _value, [source, target, stored, expected]) => {
    const seed = seedOf(source)
    const db = boot(seed, [stored, null])

    retype(db, seed, target)

    for (const table of ['content_samples', 'content_samples_drafts']) {
      expect(valuesIn(db, table).map(value => deserializeFromDb(target, value))).toEqual([expected, null])
    }
  })

  it.each(REFUSED.map(row => [name(row[0]), name(row[1]), row[2], row] as const))('%s to %s refuses %j and names the entry and its draft', (_from, _to, _value, [source, target, stored]) => {
    const seed = seedOf(source)
    const db = boot(seed, [null, stored])

    const blockers = blockersOf(db, seed, target)

    expect(blockers).toEqual(['value:live:e1', 'value:drafts:e1'])
  })

  it('uses no GLOB pattern longer than the 50 bytes D1 accepts', () => {
    const conversions = [...KEPT, ...REFUSED].map(([source, target]) => retypeExpression(source, { targetSeed: 'samples', ...target }, 'value'))

    const patterns = conversions.flatMap(sql => [...sql.matchAll(/GLOB '([^']*)'/g)].map(match => match[1]!))

    expect(patterns.length).toBeGreaterThan(0)
    expect(patterns.filter(pattern => pattern.length > 50)).toEqual([])
  })

  it('refuses a value no field could have written: an integer past the exact range and an infinite number', () => {
    const seed = seedOf(field('json'))
    const db = boot(seed, [null])
    db.exec(`ALTER TABLE content_samples DROP COLUMN value; ALTER TABLE content_samples ADD COLUMN value;
      UPDATE content_samples SET value = 9007199254740993; INSERT INTO content_samples (id, slug, value) VALUES ('inf', 'inf', 9e999)`)

    expect(blockersOf(db, seed, field('number')).filter(blocker => blocker.includes('live'))).toEqual(['value:live:e0', 'value:live:inf'])
    expect(blockersOf(db, seed, field('text'))).toEqual(['value:live:inf'])
  })

  it('fails as a whole when a value that cannot be converted is written after the check', () => {
    const seed = seedOf(field('number'))
    const db = boot(seed, [1, 5])

    expect(() => retype(db, seed, field('boolean'))).toThrow()

    expect(valuesIn(db)).toEqual([1, 5])
  })

  it('names the entries whose different texts are the same number in a unique field', () => {
    const unique = { policies: { search: false, unique: true } }
    const seed = seedOf(field('text', unique))
    const db = boot(seed, ['1.5', '1.50', '2'])

    const blockers = blockersOf(db, seed, field('number', unique))

    expect(blockers).toEqual(['duplicate:live:e0', 'duplicate:live:e1'])
  })

  it('converts a protected field only to text, since SQL cannot read what it holds', () => {
    const sealed = { policies: { classification: 'confidential' as const } }
    const seed = seedOf(field('number', sealed))
    const db = boot(seed, ['v1:sealed'])

    expect(blockersOf(db, seed, field('boolean', sealed))).toHaveLength(2)
    expect(blockersOf(db, seed, field('text', sealed))).toEqual([])
  })

  it('keeps the foreign key out of a relation that becomes text, and puts it back with known targets only', () => {
    const relation = field('relation', { targetSeed: 'samples' })
    const text = field('text', { targetSeed: 'samples' })
    const seed = seedOf(relation)
    const db = boot(seed, [null, 'e0'])

    retype(db, seed, text)
    const freed = db.prepare('PRAGMA foreign_key_list(content_samples)').all()
    db.exec(`UPDATE content_samples SET value = 'gone' WHERE id = 'e0'`)
    const blockers = blockersOf(db, seedOf(text), relation)
    db.exec(`UPDATE content_samples SET value = NULL WHERE id = 'e0'`)
    retype(db, seedOf(text), relation)

    expect(freed).toEqual([])
    expect(blockers).toEqual(['value:live:e0'])
    expect(db.prepare('PRAGMA foreign_key_list(content_samples)').all()).toHaveLength(1)
    expect(valuesIn(db)).toEqual([null, 'e0'])
  })
})
