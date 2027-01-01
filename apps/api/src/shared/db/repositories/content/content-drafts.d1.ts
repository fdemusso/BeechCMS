// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  DraftSaveConflictError,
  RepositoryError,
  activeClause,
  isMultiRelation,
  type DraftSummary,
  type IClock,
  type SaveDraftOptions,
  type Seed,
  type VersionedDraft,
} from '@beechcms/core'
import { unionAll } from '../../union-all'
import { BaseD1Repository } from '../base.repository.d1'
import type { ContentReads } from './content-reads.d1'
import type { EntryCodec } from './entry-codec'
import { jDraftTable, multiRelBranches, parseTouchedFields, type WriteGuard } from './entry-sql'
import type { EntryStatements } from './entry-statements.d1'

/** The condition a `saveDraft` carries, for the statements that go with its upsert. `undefined` when it has none. */
function draftSaveGuard(
  draftTableName: string,
  entryId: string,
  onlyIfAbsent: boolean,
  ifMatch: number | undefined,
): WriteGuard | undefined {
  if (onlyIfAbsent) {
    return { sql: `NOT EXISTS (SELECT 1 FROM ${draftTableName} WHERE entry_id = ?)`, bindings: [entryId] }
  }
  if (ifMatch !== undefined) {
    return { sql: `EXISTS (SELECT 1 FROM ${draftTableName} WHERE entry_id = ? AND updated_at = ?)`, bindings: [entryId, ifMatch] }
  }
  return undefined
}

/** Pending drafts: saving, reading, discarding and listing them. Publishing is {@link DraftPublisher}. */
export class ContentDrafts extends BaseD1Repository {
  constructor(
    database: D1Database,
    private readonly codec: EntryCodec,
    private readonly reads: ContentReads,
    private readonly statements: EntryStatements,
    private readonly clock: IClock,
  ) {
    super(database)
  }

  /** The error of a `saveDraft` whose condition did not hold, with the version the draft has now. */
  async draftSaveConflict(seed: Seed, entryId: string, expected: number | null): Promise<DraftSaveConflictError> {
    const row = await this.database
      .prepare(`SELECT updated_at FROM ${this.getTableName(seed.slug, true)} WHERE entry_id = ?`)
      .bind(entryId)
      .first<{ updated_at: number }>()
    return new DraftSaveConflictError({
      seedSlug: seed.slug,
      entryId,
      expectedUpdatedAt: expected,
      actualUpdatedAt: row?.updated_at ?? null,
    })
  }

  /**
   * Upserts a draft row for `entryId` (`INSERT ... ON CONFLICT DO UPDATE` keyed on `entry_id`)
   * plus a full delete+reinsert of each multi-relation branch's draft junction rows.
   * @returns the draft's new `updated_at`, greater than the one it replaces. A new draft's is greater than the
   *   live entry's, so the version `publishDraft` checks changes when a draft appears.
   * @throws RepositoryError if `seed.allowDrafts` is false, or on any database failure.
   * @throws DraftSaveConflictError if `options.onlyIfAbsent` is set and a draft is pending, or
   *   `options.ifMatch` is set and is not the pending draft's `updated_at`.
   */
  async saveDraft(seed: Seed, entryId: string, data: Record<string, any>, options?: SaveDraftOptions): Promise<number> {
    const onlyIfAbsent = options?.onlyIfAbsent === true
    const ifMatch = onlyIfAbsent ? undefined : options?.ifMatch
    try {
      if (!seed.allowDrafts) {
        throw new RepositoryError(`Drafts not allowed for ${seed.slug}`)
      }

      const draftTableName = this.getTableName(seed.slug, true)
      const liveTableName = this.getTableName(seed.slug)
      const thisCallTouched = seed.branches.map(b => b.alias).filter(alias => Object.hasOwn(data, alias))

      const columnNames = ['entry_id']
      const placeholders = ['?']
      const queryBindings: unknown[] = [entryId]
      const updateClauses: string[] = []

      for (const { column, value } of await this.codec.presentColumns(seed, data)) {
        columnNames.push(column)
        placeholders.push('?')
        queryBindings.push(value)
        updateClauses.push(`${column} = EXCLUDED.${column}`)
      }

      columnNames.push('_touched_fields')
      placeholders.push('?')
      queryBindings.push(JSON.stringify(thisCallTouched))
      updateClauses.push(`_touched_fields = (
        SELECT json_group_array(value) FROM (
          SELECT value FROM json_each(COALESCE(_touched_fields, '[]'))
          UNION
          SELECT value FROM json_each(excluded._touched_fields)
        )
      )`)

      columnNames.push('live_snapshot_at')
      // Read inside the INSERT rather than via a prior SELECT: one statement, no window in which the
      // live row could move between the read and the write.
      placeholders.push('live.version')
      // COALESCE keeps the value written at draft creation. An autosave must never re-base the
      // snapshot onto a live row that changed in the meantime — doing so would silently re-authorise
      // the overwrite this column exists to block. Unqualified on the left of COALESCE is the
      // pre-existing row's value; `excluded.` is the value this statement would have inserted.
      updateClauses.push('live_snapshot_at = COALESCE(live_snapshot_at, excluded.live_snapshot_at)')

      columnNames.push('updated_at')
      placeholders.push('MAX(?, COALESCE(live.version, 0) + 1)')
      queryBindings.push(this.clock.nowSeconds())
      updateClauses.push('updated_at = MAX(excluded.updated_at, updated_at + 1)')

      // A caller that read the draft's `updated_at` before computing `data` wants this write to no-op
      // (rather than silently overwrite) if another writer got there first. The insert needs the row to
      // exist, or a draft published or discarded meanwhile would come back with the caller's old values.
      const conflictGuard = ifMatch !== undefined ? ' WHERE updated_at = ?' : ''
      const presence = ifMatch !== undefined ? `EXISTS (SELECT 1 FROM ${draftTableName} WHERE entry_id = ?)` : 'true'
      // `WHERE` is always present: without it SQLite reads the `ON` of `ON CONFLICT` as a join condition.
      const source = `SELECT ${placeholders.join(', ')}
        FROM (SELECT 1) LEFT JOIN (SELECT updated_at AS version FROM ${liveTableName} WHERE id = ?) AS live
        WHERE ${presence}`
      const onConflict = onlyIfAbsent ? 'DO NOTHING' : `DO UPDATE SET ${updateClauses.join(', ')}${conflictGuard}`
      const bindings = [...queryBindings, entryId, ...(ifMatch !== undefined ? [entryId, ifMatch] : [])]

      const sql = `
        INSERT INTO ${draftTableName} (${columnNames.join(', ')})
        ${source}
        ON CONFLICT(entry_id) ${onConflict}
        RETURNING updated_at
      `

      const junctionUpdates = multiRelBranches(seed).filter(b => Object.hasOwn(data, b.alias))

      const upsert = this.database.prepare(sql).bind(...bindings)
      let written: D1Result<{ updated_at: number }>

      if (junctionUpdates.length === 0) {
        written = await upsert.all<{ updated_at: number }>()
      } else {
        // The same condition as the upsert's, for the drafted relations.
        const guard = draftSaveGuard(draftTableName, entryId, onlyIfAbsent, ifMatch)
        const junctionStmts = junctionUpdates.flatMap(branch =>
          this.statements.buildDraftJunctionReplacement(seed.slug, entryId, branch.alias, (data[branch.alias] ?? []) as string[], guard),
        )

        // A checked write runs the upsert last. On a first save the draft row does not exist until then,
        // so the foreign key from the drafted relations is checked at commit.
        const results = await this.database.batch<{ updated_at: number }>(
          guard
            ? [this.database.prepare('PRAGMA defer_foreign_keys = on'), ...junctionStmts, upsert]
            : [upsert, ...junctionStmts],
        )
        written = results[guard ? results.length - 1 : 0]
      }

      // No row comes back only when a condition did not hold: an unconditional upsert always writes.
      const version = written.results[0]?.updated_at
      if (version === undefined) throw await this.draftSaveConflict(seed, entryId, ifMatch ?? null)
      return version
    } catch (error) {
      if (error instanceof DraftSaveConflictError) throw error
      throw this.mapError(error, `saveDraft(${seed.slug}, ${entryId})`)
    }
  }

  /**
   * Fetches the draft row for `entryId`, if any, merged with its multi-relation draft arrays.
   * @returns `null` if `seed.allowDrafts` is false or no draft row exists.
   */
  async getDraft(seed: Seed, entryId: string): Promise<Record<string, any> | null> {
    return (await this.getVersionedDraft(seed, entryId))?.data ?? null
  }

  /**
   * {@link getDraft} with the row's `updated_at`, read by the same query as its values. Multi-relations
   * are read after it, so a save landing in between can only leave the version older than the data.
   * @returns `null` if `seed.allowDrafts` is false or no draft row exists.
   */
  async getVersionedDraft(seed: Seed, entryId: string): Promise<VersionedDraft | null> {
    try {
      if (!seed.allowDrafts) return null

      const draftTableName = this.getTableName(seed.slug, true)
      const draftRow = await this.database
        .prepare(`SELECT * FROM ${draftTableName} WHERE entry_id = ?`)
        .bind(entryId)
        .first<Record<string, any>>()

      if (!draftRow) return null
      return { data: await this.draftRowToData(seed, entryId, draftRow), updatedAt: draftRow.updated_at }
    } catch (error) {
      throw this.mapError(error, `getDraft(${seed.slug}, ${entryId})`)
    }
  }

  async getPublishVersion(seed: Seed, entryId: string): Promise<number | null> {
    if (!seed.allowDrafts) return this.reads.getEntryVersion(seed, entryId)
    try {
      const row = await this.database
        .prepare(`SELECT COALESCE((SELECT updated_at FROM ${this.getTableName(seed.slug, true)} WHERE entry_id = live.id), live.updated_at) AS version
          FROM ${this.getTableName(seed.slug)} AS live WHERE live.id = ?`)
        .bind(entryId)
        .first<{ version: number }>()
      return row?.version ?? null
    } catch (error) {
      throw this.mapError(error, `getPublishVersion(${seed.slug}, ${entryId})`)
    }
  }

  /** The drafted values of a raw draft row, merged with its multi-relation draft arrays. */
  async draftRowToData(seed: Seed, entryId: string, draftRow: Record<string, any>): Promise<Record<string, any>> {
    const mRelBranches = multiRelBranches(seed)
    const touchedSet = parseTouchedFields(draftRow)

    const draftData: Record<string, any> = {}

    const draftEntries = await Promise.all(
      seed.branches.map(async (branch) => {
        if (isMultiRelation(branch)) return null

        const stored = draftRow[branch.alias]
        if (stored === null) return touchedSet.has(branch.alias) ? { alias: branch.alias, val: null } : null
        return { alias: branch.alias, val: await this.codec.readField(seed, entryId, branch, stored) }
      })
    )

    for (const entry of draftEntries) {
      if (entry) {
        draftData[entry.alias] = entry.val
      }
    }

    // Fetch multi-relation draft arrays from junction draft tables
    if (mRelBranches.length > 0) {
      const stmts = mRelBranches.map(b =>
        this.database
          .prepare(`SELECT target_id FROM ${jDraftTable(seed.slug, b.alias)} WHERE entry_id = ? ORDER BY position ASC`)
          .bind(entryId),
      )
      const results = await this.database.batch(stmts)
      for (let i = 0; i < mRelBranches.length; i++) {
        const alias = mRelBranches[i].alias
        const ids = (results[i].results ?? []).map((r: any) => r.target_id as string)
        if (touchedSet.has(alias) || ids.length > 0) draftData[alias] = ids
      }
    }

    return draftData
  }

  /** Checks whether a draft row exists for `entryId`. Always `false` if `seed.allowDrafts` is false. */
  async hasDraft(seed: Seed, entryId: string): Promise<boolean> {
    try {
      if (!seed.allowDrafts) return false
      const draftTableName = this.getTableName(seed.slug, true)
      const liveTableName = this.getTableName(seed.slug)
      const draftExistsResult = await this.database
        .prepare(`SELECT 1 FROM ${draftTableName} WHERE entry_id = ? UNION SELECT 1 FROM ${liveTableName} WHERE id = ? AND status = 'draft' LIMIT 1`)
        .bind(entryId, entryId)
        .first()
      return draftExistsResult !== null
    } catch (error) {
      throw this.mapError(error, `hasDraft(${seed.slug}, ${entryId})`)
    }
  }

  /** Deletes the draft row for `entryId`, if any. A no-op if `seed.allowDrafts` is false. */
  async deleteDraft(seed: Seed, entryId: string): Promise<boolean> {
    try {
      if (!seed.allowDrafts) return false
      const draftTableName = this.getTableName(seed.slug, true)

      const hasMirror = await this.database
        .prepare(`SELECT 1 FROM ${draftTableName} WHERE entry_id = ? LIMIT 1`)
        .bind(entryId)
        .first()

      if (!hasMirror) return false

      const batchStmts: D1PreparedStatement[] = [
        this.database.prepare(`DELETE FROM ${draftTableName} WHERE entry_id = ?`).bind(entryId),
      ]
      for (const branch of multiRelBranches(seed)) {
        const jdt = jDraftTable(seed.slug, branch.alias)
        batchStmts.push(this.database.prepare(`DELETE FROM ${jdt} WHERE entry_id = ?`).bind(entryId))
      }
      await this.database.batch(batchStmts)
      return true
    } catch (error) {
      throw this.mapError(error, `deleteDraft(${seed.slug}, ${entryId})`)
    }
  }

  /**
   * Finds every pending draft across the given seeds, `UNION ALL`-ing one query per seed
   * so results span heterogeneous `content_{slug}_drafts` tables and live draft entries,
   * then left-joins each against `activity_logs` to attribute the most recent action.
   *
   * @param seeds Seeds to search; drafts are looked up per-seed since draft tables aren't unified.
   * @returns Draft summaries ordered by most-recently-updated first. `title` falls back to the
   *   draft's own `id` if the display-name column is blank on both the draft and its live counterpart.
   */
  async findPendingDrafts(seeds: Seed[]): Promise<DraftSummary[]> {
    try {
      if (seeds.length === 0) return []

      const unionSelects: string[] = []
      // Nothing is bound per seed: D1 allows 100 parameters per statement, however many seeds there are.
      const labels = new Map(seeds.map((seed) => [seed.slug, seed.labelPlural ?? seed.label]))

      for (const seed of seeds) {
        const draftTable = `content_${seed.slug}_drafts`
        const liveTable = `content_${seed.slug}`
        const titleCol = seed.displayNameAlias
        const isScalar = seed.branches.some(b => b.alias === titleCol && !isMultiRelation(b))
        const titleExpr = isScalar
          ? `COALESCE(d.${titleCol}, l.${titleCol}, l.slug, d.entry_id, l.id)`
          : `COALESCE(l.slug, d.entry_id, l.id)`

        unionSelects.push(`
          SELECT
            '${seed.slug}' AS seed_slug,
            COALESCE(d.entry_id, l.id) AS id,
            COALESCE(d.updated_at, l.updated_at) AS updated_at,
            ${titleExpr} AS title,
            d.entry_id IS NOT NULL AS has_changes
          FROM ${liveTable} l
          LEFT JOIN ${draftTable} d ON d.entry_id = l.id
          WHERE (l.status = 'draft' OR d.entry_id IS NOT NULL)${activeClause(seed, 'active', 'l')}
        `)
      }

      const sql = `
        WITH all_drafts AS (
          ${unionAll(unionSelects)}
        )
        SELECT
          ad.seed_slug   AS seedSlug,
          ad.id          AS id,
          ad.updated_at  AS updatedAt,
          ad.title       AS title,
          ad.has_changes AS hasChanges,
          al.user_name   AS lastName,
          al.user_email  AS lastEmail
        FROM all_drafts ad
        LEFT JOIN activity_logs al
          ON al.id = (
            SELECT id FROM activity_logs
            WHERE entity_id = ad.id
              AND entity_slug = ad.seed_slug
              AND action IN ('create', 'update', 'publish')
            ORDER BY created_at DESC
            LIMIT 1
          )
        ORDER BY ad.updated_at DESC
      `

      const { results } = await this.database.prepare(sql).all()

      return (results ?? []).map((row: any): DraftSummary => ({
        id: String(row.id),
        seedSlug: String(row.seedSlug),
        seedLabel: labels.get(String(row.seedSlug)) ?? String(row.seedSlug),
        title: row.title != null && String(row.title).trim() ? String(row.title) : String(row.id),
        updatedAt: Number(row.updatedAt),
        hasPendingChanges: Boolean(row.hasChanges),
        lastModifiedBy: {
          name: row.lastName ?? null,
          email: row.lastEmail ?? '',
        },
      }))
    } catch (error) {
      throw this.mapError(error, 'findPendingDrafts')
    }
  }
}
