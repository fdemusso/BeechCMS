// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Search slice — integration tier. What a write costs the full-text index, in rows read as D1 counts them, and
 * how an index made by an earlier version is replaced. node:sqlite does not report rows read.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { createTestHarness, type TestClient } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const notes = defineSeed({
  slug: 'indexed_notes',
  label: 'Note',
  labelPlural: 'Notes',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'body', label: 'Body', type: 'text' },
  ],
})

/** The index as made up to 0.13.3: every update and delete looks for `entry_id`, which has no index. */
const LEGACY_INDEX = [
  'DROP TRIGGER fts_indexed_notes_insert',
  'DROP TRIGGER fts_indexed_notes_update',
  'DROP TRIGGER fts_indexed_notes_delete',
  'DROP TABLE fts_indexed_notes',
  'DROP TABLE search_rows',
  `CREATE VIRTUAL TABLE fts_indexed_notes USING fts5(entry_id UNINDEXED, title, body, tokenize = 'unicode61')`,
  `CREATE TRIGGER fts_indexed_notes_insert AFTER INSERT ON content_indexed_notes BEGIN
     INSERT INTO fts_indexed_notes(entry_id, title, body) VALUES (new.id, new.title, new.body); END`,
  `CREATE TRIGGER fts_indexed_notes_update AFTER UPDATE OF title, body ON content_indexed_notes BEGIN
     DELETE FROM fts_indexed_notes WHERE entry_id = old.id;
     INSERT INTO fts_indexed_notes(entry_id, title, body) VALUES (new.id, new.title, new.body); END`,
  `CREATE TRIGGER fts_indexed_notes_delete AFTER DELETE ON content_indexed_notes BEGIN
     DELETE FROM fts_indexed_notes WHERE entry_id = old.id; END`,
  'INSERT INTO fts_indexed_notes(entry_id, title, body) SELECT id, title, body FROM content_indexed_notes',
]

describe('search slice — writes to the full-text index (real D1)', () => {
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    const harness = await createTestHarness({
      db: env.DB,
      seeds: [notes],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  /** D1 binds every number as a real: without the cast the ids would be `note-1.0`. */
  async function addNotes(from: number, to: number) {
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT CAST(?1 AS INTEGER) UNION ALL SELECT i + 1 FROM n WHERE i < ?2)
       INSERT INTO content_indexed_notes (id, slug, title, body)
       SELECT 'note-' || i, 'note-' || i, 'Needle ' || i, CASE WHEN i % 2 THEN 'needle again' ELSE 'hay' END FROM n`,
    ).bind(from, to).run()
  }

  async function rowsReadByWrites(id: string) {
    const updated = await env.DB.prepare(`UPDATE content_indexed_notes SET title = 'Edited' WHERE id = ?`).bind(id).run()
    const deleted = await env.DB.prepare('DELETE FROM content_indexed_notes WHERE id = ?').bind(id).run()
    expect([updated.meta.changes, deleted.meta.changes].every((changes) => changes > 0)).toBe(true)
    return { update: updated.meta.rows_read, delete: deleted.meta.rows_read }
  }

  async function search(term: string) {
    const response = await admin.get(`/api/search?q=${term}&schema_slug=indexed_notes&limit=50`)
    expect(response.status, await response.clone().text()).toBe(200)
    return response.json<{ items: unknown[]; total: number }>()
  }

  async function plan() {
    const response = await admin.post('/api/seeds/indexed_notes/mcp-plan', { candidate: notes })
    return response.json<{ ftsRebuildNeeded: boolean; expectedVersion: number }>()
  }

  it('an update and a delete read as many rows with 2000 entries as with 20', async () => {
    await addNotes(1, 20)
    const few = await rowsReadByWrites('note-10')
    await addNotes(21, 2000)

    const many = await rowsReadByWrites('note-1000')

    expect(many).toEqual(few)
    expect(Math.max(many.update, many.delete)).toBeLessThan(10)
  })

  it('applying an unchanged content type replaces an index of an earlier version and keeps the results', async () => {
    await addNotes(1, 20)
    await env.DB.batch(LEGACY_INDEX.map((statement) => env.DB.prepare(statement)))
    const before = await search('needle')
    const planned = await plan()

    const applied = await admin.post('/api/seeds/indexed_notes/mcp-apply', { candidate: notes, expectedVersion: planned.expectedVersion })

    expect(applied.status, await applied.clone().text()).toBe(200)
    expect(await applied.json()).toMatchObject({ ftsRebuilt: true })
    expect(planned.ftsRebuildNeeded).toBe(true)
    expect(before.total).toBe(20)
    expect(await search('needle')).toEqual(before)
    expect((await plan()).ftsRebuildNeeded).toBe(false)
    expect((await rowsReadByWrites('note-10')).update).toBeLessThan(10)
    expect((await search('edited')).total).toBe(0)
    expect((await search('needle')).total).toBe(19)
  })
})
