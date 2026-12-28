// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type {
  IPrivacyRepairRepository,
  PrivacyRepairFailure,
  PrivacyRepairJob,
  PrivacyRepairPhase,
  PrivacyRepairProgress,
  PrivacyRepairRequest,
} from '@beechcms/core'
import { BaseD1Repository } from './base.repository.d1'

const ACTIVE_PHASES = `('ddl', 'drafts', 'live', 'fts')`

interface JobRow {
  id: string
  slug: string
  phase: PrivacyRepairPhase
  dry_run: number
  cursor: string
  attempts: number
  scanned_count: number
  updated_count: number
  report: string
  error: PrivacyRepairFailure | null
  requested_by: string | null
  created_at: number
  updated_at: number
}

function toJob(row: JobRow): PrivacyRepairJob {
  return {
    id: row.id,
    slug: row.slug,
    phase: row.phase,
    dryRun: row.dry_run === 1,
    cursor: row.cursor,
    attempts: row.attempts,
    scannedCount: row.scanned_count,
    updatedCount: row.updated_count,
    report: JSON.parse(row.report),
    error: row.error,
    requestedBy: row.requested_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function identifier(value: string): string {
  if (!/^[a-zA-Z0-9_]+$/.test(value)) throw new Error(`Unsafe identifier: ${value}`)
  return value
}

/** An index or trigger name as read from the database, which may hold characters SQL needs quoted. */
const quoted = (name: string) => `"${name.replaceAll('"', '""')}"`

export class D1PrivacyRepairRepository extends BaseD1Repository implements IPrivacyRepairRepository {
  async request({ id, slug, requestedBy, dryRun, now }: PrivacyRepairRequest & { dryRun: boolean }): Promise<void> {
    await this.database
      .prepare(
        `INSERT INTO privacy_repair_jobs (id, slug, phase, dry_run, requested_by, created_at, updated_at)
         VALUES (?, ?, 'ddl', ?, ?, ?, ?)`,
      )
      .bind(id, slug, dryRun ? 1 : 0, requestedBy, now, now)
      .run()
  }

  async restart({ id, slug, requestedBy, now }: PrivacyRepairRequest): Promise<string> {
    // Taking the lease away stops a running step from saving a cursor that belongs to the old definition.
    // A dry run's findings are dropped: it becomes a real run.
    const row = await this.database
      .prepare(
        `INSERT INTO privacy_repair_jobs (id, slug, phase, requested_by, created_at, updated_at)
         VALUES (?, ?, 'ddl', ?, ?, ?)
         ON CONFLICT(slug) WHERE phase IN ${ACTIVE_PHASES} DO UPDATE SET
           phase = 'ddl', cursor = '', lease_token = NULL, lease_until = 0, attempts = 0,
           report = CASE WHEN dry_run = 1 THEN excluded.report ELSE report END,
           scanned_count = CASE WHEN dry_run = 1 THEN 0 ELSE scanned_count END,
           updated_count = CASE WHEN dry_run = 1 THEN 0 ELSE updated_count END,
           dry_run = 0, requested_by = excluded.requested_by, updated_at = excluded.updated_at
         RETURNING id`,
      )
      .bind(id, slug, requestedBy, now, now)
      .first<{ id: string }>()
    return row!.id
  }

  async get(id: string): Promise<PrivacyRepairJob | null> {
    const row = await this.database.prepare('SELECT * FROM privacy_repair_jobs WHERE id = ?').bind(id).first<JobRow>()
    return row ? toJob(row) : null
  }

  async getLatestBySlug(slug: string): Promise<PrivacyRepairJob | null> {
    const row = await this.database
      .prepare('SELECT * FROM privacy_repair_jobs WHERE slug = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .bind(slug)
      .first<JobRow>()
    return row ? toJob(row) : null
  }

  async getActiveBySlug(slug: string): Promise<PrivacyRepairJob | null> {
    const row = await this.database
      .prepare(`SELECT * FROM privacy_repair_jobs WHERE slug = ? AND phase IN ${ACTIVE_PHASES}`)
      .bind(slug)
      .first<JobRow>()
    return row ? toJob(row) : null
  }

  async listPendingIds(limit: number): Promise<string[]> {
    const rows = await this.database
      .prepare(`SELECT id FROM privacy_repair_jobs WHERE phase IN ${ACTIVE_PHASES} ORDER BY updated_at ASC LIMIT ?`)
      .bind(limit)
      .all<{ id: string }>()
    return (rows.results ?? []).map(row => row.id)
  }

  async claim(id: string, token: string, now: number, leaseSeconds: number): Promise<PrivacyRepairJob | null> {
    const row = await this.database
      .prepare(
        `UPDATE privacy_repair_jobs SET lease_token = ?, lease_until = ?, updated_at = ?
         WHERE id = ? AND phase IN ${ACTIVE_PHASES} AND lease_until < ? RETURNING *`,
      )
      .bind(token, now + leaseSeconds, now, id, now)
      .first<JobRow>()
    return row ? toJob(row) : null
  }

  async release(id: string, token: string): Promise<void> {
    await this.database
      .prepare('UPDATE privacy_repair_jobs SET lease_token = NULL, lease_until = 0 WHERE id = ? AND lease_token = ?')
      .bind(id, token)
      .run()
  }

  async saveProgress(id: string, token: string, progress: PrivacyRepairProgress, now: number): Promise<void> {
    const { phase, cursor, scannedCount, updatedCount, report, error } = progress
    await this.database
      .prepare(
        `UPDATE privacy_repair_jobs SET phase = ?, cursor = ?, scanned_count = ?, updated_count = ?, report = ?,
           error = ?, attempts = 0, updated_at = ?
         WHERE id = ? AND lease_token = ?`,
      )
      .bind(phase, cursor, scannedCount, updatedCount, JSON.stringify(report), error ?? null, now, id, token)
      .run()
  }

  async recordFailure(id: string, token: string, maxAttempts: number, now: number): Promise<void> {
    await this.database
      .prepare(
        `UPDATE privacy_repair_jobs SET attempts = attempts + 1,
           phase = CASE WHEN attempts + 1 >= ? THEN 'failed' ELSE phase END,
           error = CASE WHEN attempts + 1 >= ? THEN 'step_failed' ELSE error END,
           updated_at = ?
         WHERE id = ? AND lease_token = ?`,
      )
      .bind(maxAttempts, maxAttempts, now, id, token)
      .run()
  }

  async getColumns(table: string): Promise<Set<string> | null> {
    const rows = await this.database.prepare(`PRAGMA table_info(${identifier(table)})`).all<{ name: string }>()
    return rows.results?.length ? new Set(rows.results.map(row => row.name)) : null
  }

  async sampleSealed(table: string, column: string, limit: number): Promise<string[]> {
    const name = identifier(column)
    const rows = await this.database
      .prepare(
        `SELECT ${name} AS value FROM ${identifier(table)}
         WHERE typeof(${name}) = 'text' AND substr(${name}, 1, 3) = 'v1:' LIMIT ?`,
      )
      .bind(limit)
      .all<{ value: string }>()
    return (rows.results ?? []).map(row => row.value)
  }

  async readRows(input: {
    table: string
    keyColumn: string
    columns: string[]
    after: string
    limit: number
    slugTable?: string
  }): Promise<Array<Record<string, unknown>>> {
    const table = identifier(input.table)
    const key = identifier(input.keyColumn)
    const projection = [key, ...input.columns.map(identifier)].map(column => `${table}.${column} AS ${column}`)
    if (input.slugTable) {
      projection.push(`(SELECT slug FROM ${identifier(input.slugTable)} WHERE id = ${table}.${key}) AS slug`)
    }
    const rows = await this.database
      .prepare(`SELECT ${projection.join(', ')} FROM ${table} WHERE ${table}.${key} > ? ORDER BY ${table}.${key} LIMIT ?`)
      .bind(input.after, input.limit)
      .all<Record<string, unknown>>()
    return rows.results ?? []
  }

  async replaceValues(input: {
    table: string
    keyColumn: string
    key: string
    expected: Record<string, unknown>
    next: Record<string, unknown>
  }): Promise<'updated' | 'stale'> {
    const table = identifier(input.table)
    const set = Object.keys(input.next).map(column => `${identifier(column)} = ?`)
    // `IS`, not `=`: the expected value may be NULL.
    const where = [`${identifier(input.keyColumn)} = ?`, ...Object.keys(input.expected).map(column => `${identifier(column)} IS ?`)]
    try {
      const result = await this.database
        .prepare(`UPDATE ${table} SET ${set.join(', ')} WHERE ${where.join(' AND ')}`)
        .bind(...Object.values(input.next), input.key, ...Object.values(input.expected))
        .run()
      return (result.meta.changes ?? 0) > 0 ? 'updated' : 'stale'
    } catch (error) {
      throw this.mapError(error, `replaceValues(${table})`)
    }
  }

  async redactLogTitles({ slug, table, dryRun }: { slug: string; table: string; dryRun: boolean }): Promise<number> {
    // The log files a row under the seed, which outlives a purge, or (public submissions) under the entry's own
    // slug: those are matched by the id of an entry that still exists.
    const rows = `entity_type = 'content'
      AND (entity_id IN (SELECT id FROM ${identifier(table)})
        OR entity_id IN (SELECT entity_id FROM activity_logs
          WHERE entity_type = 'content' AND entity_slug = ? AND user_id IS NOT 'public'))
      AND CASE WHEN json_valid(details)
        THEN json_type(details, '$.title') IS NOT NULL AND json_extract(details, '$.title') IS NOT entity_id
        ELSE 0 END`
    if (dryRun) {
      const found = await this.database.prepare(`SELECT COUNT(*) AS n FROM activity_logs WHERE ${rows}`).bind(slug).first<{ n: number }>()
      return found?.n ?? 0
    }
    const result = await this.database
      .prepare(`UPDATE activity_logs SET details = json_set(details, '$.title', entity_id) WHERE ${rows}`)
      .bind(slug)
      .run()
    return result.meta.changes ?? 0
  }

  async hasBooleanCheck(table: string, column: string): Promise<boolean> {
    const row = await this.database
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .bind(identifier(table))
      .first<{ sql: string }>()
    const name = identifier(column)
    const check = new RegExp(`CHECK\\s*\\(\\s*["\`]?${name}["\`]?\\s+IN\\s*\\(\\s*0\\s*,\\s*1\\s*\\)\\s*\\)`, 'i')
    return check.test(row?.sql ?? '')
  }

  async dropColumnConstraints(table: string, column: string, sqlType: 'TEXT' | 'REAL' | 'INTEGER'): Promise<void> {
    const name = identifier(column)
    const target = identifier(table)
    const temporary = `${name}__repair`
    const objects = await this.database
      .prepare(`SELECT type, name, sql FROM sqlite_master WHERE tbl_name = ? AND type IN ('index', 'trigger') AND sql IS NOT NULL`)
      .bind(target)
      .all<{ type: 'index' | 'trigger'; name: string; sql: string }>()
    // SQLite refuses to drop a column an index or trigger names. All triggers of the table go and come back:
    // picking the ones that mention the column is not worth getting wrong.
    const mentionsColumn = new RegExp(`\\b${name}\\b`, 'i')
    const detached = (objects.results ?? []).filter(object => object.type === 'trigger' || mentionsColumn.test(object.sql))

    // One batch: one transaction. A table rebuild is not an option, D1 keeps foreign keys on and dropping the
    // old table would cascade into the rows that reference it.
    await this.database.batch([
      ...detached.map(object => this.database.prepare(`DROP ${object.type === 'index' ? 'INDEX' : 'TRIGGER'} ${quoted(object.name)}`)),
      this.database.prepare(`ALTER TABLE ${target} ADD COLUMN ${temporary} ${sqlType}`),
      this.database.prepare(`UPDATE ${target} SET ${temporary} = ${name}`),
      this.database.prepare(`ALTER TABLE ${target} DROP COLUMN ${name}`),
      this.database.prepare(`ALTER TABLE ${target} RENAME COLUMN ${temporary} TO ${name}`),
      ...detached.map(object => this.database.prepare(object.sql)),
    ])
  }
}
