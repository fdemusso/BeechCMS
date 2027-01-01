// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Branch, Seed } from '../types.js'
import { planCreateSeed, planDropBranch, planDropOrphanColumn, planExtendSeed, planRenameBranch, planRetypeBranch } from './seed-ddl.js'
import { readSqliteState } from './test-support/sqlite-state.js'

const title: Branch = { id: 'br_01', alias: 'title', label: 'Title', type: 'text' }
const name: Branch = { id: 'br_02', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true, policies: { search: true } }
const active: Branch = { id: 'br_03', alias: 'active', label: 'Active', type: 'boolean' }

const seedOf = (...branches: Branch[]): Seed => ({ slug: 'people', label: 'People', displayNameAlias: 'title', allowDrafts: true, branches })

describe('write rules — executed against SQLite', () => {
  let db: DatabaseSync

  beforeEach(() => {
    db = new DatabaseSync(':memory:')
  })

  const run = (statements: string[]) => statements.forEach(statement => db.exec(statement))
  const state = (seed: Seed) => readSqliteState(db, seed)
  const save = (seed: Seed, previous: Seed) => run(planExtendSeed(seed, state(seed), previous).statements)
  const insert = (id: string, values: Record<string, unknown>) => {
    const columns = ['id', 'slug', ...Object.keys(values)]
    db.prepare(`INSERT INTO content_people (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
      .run(id, id, ...(Object.values(values) as string[]))
  }

  /** Columns, without order, and triggers: everything that limits what the tables accept. */
  const constraints = () => ({
    columns: ['content_people', 'content_people_drafts'].map(table =>
      (db.prepare(`SELECT name, type, "notnull" AS required, dflt_value FROM pragma_table_info('${table}') ORDER BY name`).all())),
    rules: db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'rule\\_%' ESCAPE '\\' ORDER BY name`).all(),
    checks: db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND sql LIKE '%IN (0, 1)%'`).all(),
  })

  const expectEnforced = () => {
    expect(() => insert('no-name', { active: 1 })).toThrow('NOT NULL constraint failed: content_people.name')
    expect(() => insert('bad-flag', { name: 'x', active: 9 })).toThrow('CHECK constraint failed: content_people.active')
  }

  const text = (branch: Branch): Branch => ({ ...branch, type: 'text' })
  const optional = (branch: Branch): Branch => ({ ...branch, requiredOnCreate: false })
  const paths: [string, () => void][] = [
    ['fields added later', () => { run(planCreateSeed(seedOf(title))); save(seedOf(title, name, active), seedOf(title)) }],
    ['a field that becomes required', () => {
      run(planCreateSeed(seedOf(title, optional(name), active)))
      save(seedOf(title, name, active), seedOf(title, optional(name), active))
    }],
    ['fields retyped', () => {
      const before = seedOf(title, { ...name, type: 'richtext' }, text(active))
      run(planCreateSeed(before))
      run(planRetypeBranch(before, name, state(before)))
      const middle = seedOf(title, name, text(active))
      run(planRetypeBranch(middle, active, state(middle)))
    }],
    ['a field renamed', () => {
      const before = seedOf(title, { ...name, alias: 'label' }, { ...active, alias: 'flag' })
      run(planCreateSeed(before))
      run(planRenameBranch(before, 'label', 'name', state(before)))
      const middle = seedOf(title, name, { ...active, alias: 'flag' })
      run(planRenameBranch(middle, 'flag', 'active', state(middle)))
    }],
    ['another field dropped', () => {
      const extra: Branch = { ...active, id: 'br_04', alias: 'extra', requiredOnCreate: true }
      const before = seedOf(title, name, active, extra)
      run(planCreateSeed(before))
      run(planDropBranch(before, 'extra', state(before)))
    }],
    ['an orphan column dropped', () => {
      const extra: Branch = { ...active, id: 'br_04', alias: 'extra', requiredOnCreate: true }
      run(planCreateSeed(seedOf(title, name, active, extra)))
      const after = seedOf(title, name, active)
      run(planDropOrphanColumn(after, 'extra', state(after)))
    }],
  ]

  it.each(paths)('a table with %s has the constraints of one created from scratch', (_path, build) => {
    build()
    const altered = constraints()
    expectEnforced()

    db = new DatabaseSync(':memory:')
    run(planCreateSeed(seedOf(title, name, active)))

    expect(altered).toEqual(constraints())
  })

  it('lets a draft be incomplete but not hold a boolean out of range', () => {
    run(planCreateSeed(seedOf(title, name, active)))
    insert('a', { name: 'x' })

    db.exec(`INSERT INTO content_people_drafts (entry_id, active) VALUES ('a', NULL)`)

    expect(() => db.exec('UPDATE content_people_drafts SET active = 9')).toThrow('CHECK constraint failed: content_people_drafts.active')
  })

  it('leaves the rules of another seed whose table has the name of the draft table', () => {
    const namesake: Seed = { ...seedOf(title, name), slug: 'people_drafts', allowDrafts: false }
    const people: Seed = { ...seedOf(title), allowDrafts: false }
    run(planCreateSeed(people))
    run(planCreateSeed(namesake))

    save({ ...people, branches: [title, active] }, people)

    expect(() => db.exec(`INSERT INTO content_people_drafts (id, slug) VALUES ('a', 'a')`)).toThrow('NOT NULL constraint failed: content_people_drafts.name')
  })

  it('has no range for a protected boolean, whose value is stored sealed', () => {
    run(planCreateSeed(seedOf(title, { ...active, policies: { classification: 'confidential' } })))

    insert('a', { active: 'v1:sealed' })

    expect(db.prepare('SELECT active FROM content_people').get()).toEqual({ active: 'v1:sealed' })
  })

  it('leaves stored values that break a new rule as they are, and refuses only new ones', () => {
    run(planCreateSeed(seedOf(title)))
    // What earlier versions made of a boolean added to a seed that existed.
    db.exec('ALTER TABLE content_people ADD COLUMN active INTEGER; ALTER TABLE content_people_drafts ADD COLUMN active INTEGER')
    insert('a', { active: 9 })

    save(seedOf(title, name, active), seedOf(title, active))
    db.exec(`UPDATE content_people SET title = 'edited', name = NULL, active = 9 WHERE id = 'a'`)

    expect(db.prepare('SELECT title, name, active FROM content_people').get()).toEqual({ title: 'edited', name: null, active: 9 })
    expect(() => db.exec('UPDATE content_people SET active = 8')).toThrow('CHECK constraint failed')
    db.exec(`UPDATE content_people SET name = 'x', active = 1`)
    expect(() => db.exec('UPDATE content_people SET name = NULL')).toThrow('NOT NULL constraint failed')
  })

  describe('a table an earlier version created with NOT NULL and CHECK', () => {
    const before = seedOf(title, name, active)

    beforeEach(() => {
      for (const statement of planCreateSeed(before).filter(sql => !sql.includes('TRIGGER IF NOT EXISTS rule_'))) {
        db.exec(statement
          .replace('  name  TEXT,', statement.includes('_drafts') ? '  name  TEXT,' : '  name  TEXT NOT NULL,')
          .replace('  active  INTEGER,', '  active  INTEGER CHECK (active IN (0, 1)),'))
      }
      insert('a', { name: 'kept', active: 1 })
    })

    it('keeps its columns while the field stays required', () => {
      const { statements } = planExtendSeed(before, state(before), before)

      expect(statements.some(sql => sql.includes('__retype_'))).toBe(false)
      run(statements)
      expectEnforced()
    })

    it.each([
      ['stops being required', seedOf(title, optional(name), active)],
      ['is removed from the definition', seedOf(title, active)],
    ])('accepts entries without the value once the field %s, and keeps the stored ones and the index', (_change, after) => {
      const plan = planExtendSeed(after, state(after), before)

      run(plan.statements)
      insert('b', { active: 0 })

      expect(plan.ftsRebuildNeeded).toBe(true)
      expect(db.prepare('SELECT name FROM content_people ORDER BY id').all()).toEqual([{ name: 'kept' }, { name: null }])
      const indexed = db.prepare(`SELECT name FROM pragma_index_list('content_people') WHERE name = 'idx_people:name'`).all()
      expect(indexed).toHaveLength(after.branches.includes(active) && after.branches.length === 3 ? 1 : 0)
    })
  })
})
