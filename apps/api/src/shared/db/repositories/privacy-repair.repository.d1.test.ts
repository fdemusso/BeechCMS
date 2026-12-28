// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { UniqueConflictError } from '@beechcms/core'
import { D1TestDatabase } from '../../../../test/helpers/d1-test-database'
import { D1PrivacyRepairRepository } from './privacy-repair.repository.d1'

const NOW = 1_700_000_000
const report = { fields: {}, issues: {}, rebuiltColumns: [] }
const progress = { phase: 'live' as const, cursor: 'a', scannedCount: 1, updatedCount: 1, report }

describe('D1PrivacyRepairRepository', () => {
  let db: D1TestDatabase
  let repository: D1PrivacyRepairRepository

  beforeEach(() => {
    db = new D1TestDatabase({
      seedSql: [
        `CREATE TABLE content_people (id TEXT PRIMARY KEY, slug TEXT, email TEXT, active INTEGER CHECK (active IN (0, 1)))`,
        `CREATE UNIQUE INDEX people_email ON content_people (email)`,
        `CREATE INDEX people_active ON content_people (active)`,
        `CREATE TABLE content_people_drafts (entry_id TEXT PRIMARY KEY, email TEXT)`,
        `INSERT INTO content_people VALUES ('a', 'ada', 'v1:sealed', 1), ('b', 'bea', 'bea@example.com', 0)`,
        `INSERT INTO content_people_drafts VALUES ('b', 'draft@example.com')`,
      ],
    })
    repository = new D1PrivacyRepairRepository(db)
  })

  const request = (id: string, dryRun = false) => repository.request({ id, slug: 'people', requestedBy: null, dryRun, now: NOW })

  it('keeps one active job per seed and lists it as pending', async () => {
    await request('j1')

    await expect(request('j2')).rejects.toThrow()

    expect(await repository.getActiveBySlug('people')).toMatchObject({ id: 'j1', phase: 'ddl', dryRun: false })
    expect(await repository.getLatestBySlug('people')).toMatchObject({ id: 'j1' })
    expect(await repository.listPendingIds(5)).toEqual(['j1'])
    expect(await repository.get('missing')).toBeNull()
  })

  it('restart turns the active dry run into a real run from the start', async () => {
    await request('j1', true)

    const id = await repository.restart({ id: 'j2', slug: 'people', requestedBy: 'u1', now: NOW + 1 })

    expect(id).toBe('j1')
    expect(await repository.get('j1')).toMatchObject({ phase: 'ddl', dryRun: false, requestedBy: 'u1', scannedCount: 0 })
  })

  it('a claimed job is held until released, and only the holder saves progress', async () => {
    await request('j1')
    await repository.claim('j1', 'first', NOW, 60)

    const second = await repository.claim('j1', 'second', NOW + 1, 60)
    await repository.saveProgress('j1', 'second', progress, NOW + 2)
    await repository.saveProgress('j1', 'first', { ...progress, phase: 'fts' }, NOW + 3)
    await repository.release('j1', 'first')

    expect(second).toBeNull()
    expect(await repository.get('j1')).toMatchObject({ phase: 'fts', cursor: 'a', error: null })
    expect(await repository.claim('j1', 'second', NOW + 4, 60)).toMatchObject({ id: 'j1' })
  })

  it('fails a job for good at the last attempt', async () => {
    await request('j1')
    await repository.claim('j1', 't', NOW, 60)

    await repository.recordFailure('j1', 't', 2, NOW)
    const afterFirst = await repository.get('j1')
    await repository.recordFailure('j1', 't', 2, NOW)

    expect(afterFirst).toMatchObject({ phase: 'ddl', attempts: 1, error: null })
    expect(await repository.get('j1')).toMatchObject({ phase: 'failed', error: 'step_failed' })
  })

  it('reads columns, sealed samples and pages of rows', async () => {
    const columns = await repository.getColumns('content_people')
    const missing = await repository.getColumns('content_nothing')
    const sealed = await repository.sampleSealed('content_people', 'email', 5)
    const rows = await repository.readRows({ table: 'content_people_drafts', keyColumn: 'entry_id', columns: ['email'], after: '', limit: 5, slugTable: 'content_people' })

    expect(columns).toEqual(new Set(['id', 'slug', 'email', 'active']))
    expect(missing).toBeNull()
    expect(sealed).toEqual(['v1:sealed'])
    expect(rows).toEqual([{ entry_id: 'b', email: 'draft@example.com', slug: 'bea' }])
  })

  it('replaces a value only while it is the one read, and reports a taken unique value', async () => {
    const write = (expected: string, next: string) =>
      repository.replaceValues({ table: 'content_people', keyColumn: 'id', key: 'b', expected: { email: expected }, next: { email: next } })

    const stale = await write('other@example.com', 'x')
    const taken = write('bea@example.com', 'v1:sealed')

    expect(stale).toBe('stale')
    await expect(taken).rejects.toBeInstanceOf(UniqueConflictError)
    expect(await write('bea@example.com', 'new@example.com')).toBe('updated')
  })

  it('drops the value check of a column and keeps its values and indexes', async () => {
    const before = await repository.hasBooleanCheck('content_people', 'active')

    await repository.dropColumnConstraints('content_people', 'active', 'INTEGER')

    expect(before).toBe(true)
    expect(await repository.hasBooleanCheck('content_people', 'active')).toBe(false)
    const rows = await db.prepare('SELECT active FROM content_people ORDER BY id').all<{ active: number }>()
    expect(rows.results.map((row) => row.active)).toEqual([1, 0])
    const index = await db.prepare(`SELECT name FROM sqlite_master WHERE name = 'people_active'`).first()
    expect(index).not.toBeNull()
  })

  it('counts, then replaces, the log titles of the seed without deleting a row', async () => {
    const log = (id: string, entityId: string, slug: string, details: string | null) =>
      db.prepare(`INSERT INTO activity_logs (id, user_id, user_email, action, entity_type, entity_id, entity_slug, details) VALUES (?, 'u1', 'u@x', 'create', 'content', ?, ?, ?)`)
        .bind(id, entityId, slug, details).run()
    await log('1', 'a', 'people', '{"title":"Ada","note":"kept"}')
    await log('2', 'purged', 'people', '{"title":"Gone"}')
    await log('3', 'elsewhere', 'posts', '{"title":"Post"}')
    await log('4', 'a', 'people', null)

    const counted = await repository.redactLogTitles({ slug: 'people', table: 'content_people', dryRun: true })
    const replaced = await repository.redactLogTitles({ slug: 'people', table: 'content_people', dryRun: false })

    expect([counted, replaced]).toEqual([2, 2])
    const rows = await db.prepare('SELECT details FROM activity_logs ORDER BY id').all<{ details: string | null }>()
    expect(rows.results.map((row) => row.details)).toEqual(['{"title":"a","note":"kept"}', '{"title":"purged"}', '{"title":"Post"}', null])
  })

  it('refuses a name that is not an identifier', async () => {
    await expect(repository.getColumns('content_people; --')).rejects.toThrow('Unsafe identifier')
  })
})
