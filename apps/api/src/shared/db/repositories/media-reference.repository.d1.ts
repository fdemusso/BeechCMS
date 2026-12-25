// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  MEDIA_PUBLIC_REFERENCES_TABLE as REFERENCES,
  MEDIA_REFERENCE_DIRTY_TABLE as DIRTY,
  MEDIA_REFERENCE_SCOPES_TABLE as SCOPES,
  activeClause,
  tableName,
  type IClock,
  type IMediaReferenceRepository,
  type MediaPublicationOptions,
  type MediaReferenceRealignment,
  type MediaReferenceUpdate,
  type PendingMediaReference,
  type Seed,
} from '@beechcms/core'

// Both guards of a commit: the entry was not written again since it was read (`seq`), and the seed's public
// fields are still the ones the keys were computed with (`signature`). ?1 scope, ?2 entry id, ?3 seq, ?4 signature.
const UNCHANGED = `EXISTS (SELECT 1 FROM ${DIRTY} WHERE scope = ?1 AND entry_id = ?2 AND seq = ?3)
  AND EXISTS (SELECT 1 FROM ${SCOPES} WHERE scope = ?1 AND signature = ?4)`

const PURGE_PENDING = 'media_purge_pending'

// A file stays queued for a cache purge only while no public reference holds it. Run last in a batch that dropped
// references: a key another entry still references (or one republished meanwhile) is withdrawn from the queue.
const WITHDRAW_STILL_PUBLIC = `DELETE FROM ${PURGE_PENDING} WHERE reason = 'unpublished' AND object_key IN (SELECT object_key FROM ${REFERENCES})`

export class D1MediaReferenceRepository implements IMediaReferenceRepository {
  constructor(private readonly db: D1Database, private readonly clock: IClock) {}

  /** Queues the keys of `scope`'s references for a cache purge; they are the candidates of a drop that follows. */
  private queueScopeForPurge(scope: string): D1PreparedStatement {
    return this.db.prepare(
      `INSERT OR IGNORE INTO ${PURGE_PENDING} (object_key, reason, created_at) SELECT DISTINCT object_key, 'unpublished', ? FROM ${REFERENCES} WHERE scope = ?`,
    ).bind(this.clock.nowSeconds(), scope)
  }

  async isPublic(key: string): Promise<boolean> {
    const row = await this.db.prepare(`SELECT 1 AS hit FROM ${REFERENCES} WHERE object_key = ? LIMIT 1`).bind(key).first<{ hit: number }>()
    return row !== null
  }

  async findPrivateFile(): Promise<{ key: string; mimeType: string } | null> {
    const row = await this.db.prepare(
      `SELECT m.key AS key, m.mime_type AS mimeType FROM media_objects m
       WHERE NOT EXISTS (SELECT 1 FROM ${REFERENCES} r WHERE r.object_key = m.key)
       ORDER BY m.created_at DESC, m.key DESC LIMIT 1`,
    ).first<{ key: string; mimeType: string }>()
    return row ?? null
  }

  async readScopes(): Promise<ReadonlyMap<string, string>> {
    const { results } = await this.db.prepare(`SELECT scope, signature FROM ${SCOPES}`).all<{ scope: string; signature: string }>()
    return new Map((results ?? []).map((row) => [row.scope, row.signature]))
  }

  async realign(realignment: MediaReferenceRealignment): Promise<void> {
    const statements: D1PreparedStatement[] = realignment.statements.map((statement) => this.db.prepare(statement))
    let dropsReferences = false
    for (const plan of realignment.scopes) {
      if (plan.revoke) {
        dropsReferences = true
        statements.push(this.queueScopeForPurge(plan.scope), this.db.prepare(`DELETE FROM ${REFERENCES} WHERE scope = ?`).bind(plan.scope))
      }
      if (plan.signature !== '') {
        // `WHERE true` lets SQLite parse the upsert clause after a SELECT.
        statements.push(this.db.prepare(
          `INSERT INTO ${DIRTY} (scope, entry_id, seq) SELECT ?, id, 1 FROM ${plan.table} WHERE true
           ON CONFLICT(scope, entry_id) DO UPDATE SET seq = seq + 1`,
        ).bind(plan.scope))
      }
      statements.push(this.db.prepare(
        `INSERT INTO ${SCOPES} (scope, signature) VALUES (?, ?) ON CONFLICT(scope) DO UPDATE SET signature = excluded.signature`,
      ).bind(plan.scope, plan.signature))
    }
    for (const scope of realignment.removedScopes) {
      dropsReferences = true
      statements.push(
        this.queueScopeForPurge(scope),
        this.db.prepare(`DELETE FROM ${REFERENCES} WHERE scope = ?`).bind(scope),
        this.db.prepare(`DELETE FROM ${DIRTY} WHERE scope = ?`).bind(scope),
        this.db.prepare(`DELETE FROM ${SCOPES} WHERE scope = ?`).bind(scope),
      )
    }
    if (realignment.sentinel !== undefined) {
      statements.push(
        this.db.prepare(`DELETE FROM ${SCOPES} WHERE scope LIKE '@triggers:%' AND scope <> ?`).bind(realignment.sentinel),
        this.db.prepare(`INSERT OR IGNORE INTO ${SCOPES} (scope, signature) VALUES (?, '')`).bind(realignment.sentinel),
      )
    }
    if (statements.length === 0) return
    if (dropsReferences) statements.push(this.db.prepare(WITHDRAW_STILL_PUBLIC))
    // One D1 batch is one transaction: the sentinel never exists without the triggers and scopes before it.
    await this.db.batch(statements)
  }

  async pending(limit: number): Promise<PendingMediaReference[]> {
    // Only scopes the index has aligned: the marks of a seed it could not realign would otherwise fill every
    // batch and starve the others (their commits are refused until that seed has a stored signature).
    const { results } = await this.db
      .prepare(`SELECT d.scope, d.entry_id, d.seq FROM ${DIRTY} d JOIN ${SCOPES} s ON s.scope = d.scope LIMIT ?`)
      .bind(limit)
      .all<{ scope: string; entry_id: string; seq: number }>()
    return (results ?? []).map((row) => ({ scope: row.scope, entryId: row.entry_id, seq: row.seq }))
  }

  async readLiveValues(
    seed: Seed,
    aliases: readonly string[],
    ids: readonly string[],
    options: MediaPublicationOptions,
  ): Promise<ReadonlyMap<string, unknown[]>> {
    if (ids.length === 0 || aliases.length === 0) return new Map()
    const placeholders = ids.map(() => '?').join(', ')
    const published = options.publishedOnly ? ` AND status = 'published'` : ''
    let rows: Record<string, unknown>[]
    try {
      const { results } = await this.db
        .prepare(`SELECT id, ${aliases.join(', ')} FROM ${tableName(seed)} WHERE id IN (${placeholders})${activeClause(seed)}${published}`)
        .bind(...ids)
        .all<Record<string, unknown>>()
      rows = results ?? []
    } catch (error) {
      // A seed whose table is gone holds no live entry. Any other failure must surface: reading nothing
      // would make every file of the seed private and look like a deliberate change.
      if (error instanceof Error && /no such table/i.test(error.message)) return new Map()
      throw error
    }
    return new Map(rows.map((row) => [String(row.id), aliases.map((alias) => row[alias])]))
  }

  async commit(updates: readonly MediaReferenceUpdate[]): Promise<number> {
    if (updates.length === 0) return 0
    const statements: D1PreparedStatement[] = []
    const clears: number[] = []
    for (const update of updates) {
      const guard = [update.scope, update.entryId, update.seq, update.signature] as const
      // The keys the entry holds now are the ones its new references may drop; the queue is trimmed after the inserts.
      statements.push(this.db.prepare(
        `INSERT OR IGNORE INTO ${PURGE_PENDING} (object_key, reason, created_at)
         SELECT object_key, 'unpublished', ?5 FROM ${REFERENCES} WHERE scope = ?1 AND entry_id = ?2 AND ${UNCHANGED}`,
      ).bind(...guard, this.clock.nowSeconds()))
      statements.push(this.db.prepare(`DELETE FROM ${REFERENCES} WHERE scope = ?1 AND entry_id = ?2 AND ${UNCHANGED}`).bind(...guard))
      for (const key of update.keys) {
        statements.push(this.db.prepare(
          `INSERT OR IGNORE INTO ${REFERENCES} (object_key, scope, entry_id) SELECT ?5, ?1, ?2 WHERE ${UNCHANGED}`,
        ).bind(...guard, key))
      }
      // Last: the inserts above read the mark this statement clears.
      clears.push(statements.length)
      statements.push(this.db.prepare(`DELETE FROM ${DIRTY} WHERE scope = ?1 AND entry_id = ?2 AND seq = ?3
        AND EXISTS (SELECT 1 FROM ${SCOPES} WHERE scope = ?1 AND signature = ?4)`).bind(...guard))
    }
    // After the clears, so their positions stay the ones recorded above.
    statements.push(this.db.prepare(WITHDRAW_STILL_PUBLIC))
    const results = await this.db.batch(statements)
    return clears.reduce((cleared, index) => cleared + (results[index]?.meta.changes ?? 0), 0)
  }
}
