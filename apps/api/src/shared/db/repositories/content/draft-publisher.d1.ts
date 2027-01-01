// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  DraftConflictError,
  DraftIncompleteError,
  DraftSaveConflictError,
  EntryConflictError,
  EntryNotFoundError,
  RelationTargetNotFoundError,
  activeClause,
  hasBlindIndex,
  isMultiRelation,
  type Branch,
  type IClock,
  type PublishDraftOptions,
  type Seed,
} from '@beechcms/core'
import { BaseD1Repository } from '../base.repository.d1'
import type { ContentDrafts } from './content-drafts.d1'
import type { ContentReads } from './content-reads.d1'
import {
  BUMP_VERSION_SQL,
  jDraftTable,
  multiRelBranches,
  parseTouchedFields,
  singleRelBranches,
  type WriteGuard,
} from './entry-sql'
import type { EntryStatements } from './entry-statements.d1'

/** The refusals a publish reports as they are. Anything else is a database failure. */
const PUBLISH_REFUSALS = [
  DraftConflictError,
  DraftSaveConflictError,
  EntryConflictError,
  DraftIncompleteError,
  EntryNotFoundError,
  RelationTargetNotFoundError,
]

/**
 * The columns a publish copies: those the draft wrote. The draft already holds the stored form, so each is
 * copied as it is, the value and its blind index together.
 */
function draftedColumns(
  seed: Seed,
  draftRow: Record<string, any>,
  touchedFields: Set<string>,
): Array<{ column: string; value: unknown }> {
  return seed.branches
    .filter(branch => !isMultiRelation(branch) && (touchedFields.has(branch.alias) || draftRow[branch.alias] !== null))
    .flatMap(branch => [
      { column: branch.alias, value: draftRow[branch.alias] },
      ...(hasBlindIndex(branch) ? [{ column: `${branch.alias}_bidx`, value: draftRow[`${branch.alias}_bidx`] ?? null }] : []),
    ])
}

/** Promotes a draft to the live entry. */
export class DraftPublisher extends BaseD1Repository {
  constructor(
    database: D1Database,
    private readonly reads: ContentReads,
    private readonly drafts: ContentDrafts,
    private readonly statements: EntryStatements,
    private readonly clock: IClock,
  ) {
    super(database)
  }

  /**
   * Promotes a draft to the live entry: validates all relation targets referenced by the
   * draft still exist, copies the draft's scalar fields into the live row, replaces the
   * live junction rows with the draft's, sets status to 'published', and deletes the draft — all as one batch.
   * If no mirror draft row exists but the live entry has status = 'draft', updates status to 'published'.
   * A no-op if `seed.allowDrafts` is false.
   *
   * @throws EntryNotFoundError if no draft row exists for `entryId`.
   * @throws DraftIncompleteError if `options.check` rejects the drafted values.
   * @throws RelationTargetNotFoundError if any relation the draft references no longer exists or is in the Trash.
   * @throws DraftConflictError if the live row was written after the draft captured
   *   `live_snapshot_at`. A NULL snapshot (legacy draft, or a draft table that predates the column)
   *   disables the check.
   * @throws DraftSaveConflictError if the draft is not at `options.ifMatch`, or was saved, started or discarded
   *   while this ran.
   * @throws EntryConflictError if the entry itself is the draft and is not at `options.ifMatch`, or was written
   *   while this ran.
   */
  async publishDraft(seed: Seed, entryId: string, options?: PublishDraftOptions): Promise<void> {
    if (!seed.allowDrafts) return
    try {
      const draftRow = await this.database
        .prepare(`SELECT * FROM ${this.getTableName(seed.slug, true)} WHERE entry_id = ?`)
        .bind(entryId)
        .first<Record<string, any>>()

      if (draftRow) await this.publishDraftRow(seed, entryId, draftRow, options)
      else await this.publishDraftEntry(seed, entryId, options)
    } catch (error) {
      if (PUBLISH_REFUSALS.some(refusal => error instanceof refusal)) throw error
      throw this.mapError(error, `publishDraft(${seed.slug}, ${entryId})`)
    }
  }

  /** Publishes an entry that is itself the draft: its status is 'draft' and no draft row exists. */
  private async publishDraftEntry(seed: Seed, entryId: string, options?: PublishDraftOptions): Promise<void> {
    const draftTableName = this.getTableName(seed.slug, true)
    const liveTableName = this.getTableName(seed.slug)

    const liveRow = await this.database
      .prepare(`SELECT updated_at FROM ${liveTableName} WHERE id = ? AND status = 'draft'${activeClause(seed)}`)
      .bind(entryId)
      .first<{ updated_at: number }>()

    if (!liveRow) {
      throw new EntryNotFoundError(`No draft found for ${entryId} in ${seed.slug}`)
    }
    const liveVersion = liveRow.updated_at
    if (options?.ifMatch !== undefined && options.ifMatch !== liveVersion) {
      throw await this.reads.notFoundOrConflict(seed, entryId, options.ifMatch)
    }

    await options?.check?.(null)
    // Same version and still no draft: what the check approved is what goes live.
    const published = await this.database
      .prepare(`UPDATE ${liveTableName} SET status = 'published', ${BUMP_VERSION_SQL}
        WHERE id = ?${activeClause(seed)} AND updated_at = ? AND NOT EXISTS (SELECT 1 FROM ${draftTableName} WHERE entry_id = ?)`)
      .bind(this.clock.nowSeconds(), entryId, liveVersion, entryId)
      .run()
    if ((published.meta?.changes ?? 0) === 0) {
      const conflict = await this.drafts.draftSaveConflict(seed, entryId, null)
      throw conflict.actualUpdatedAt === null ? await this.reads.notFoundOrConflict(seed, entryId, liveVersion) : conflict
    }
  }

  /** Copies a draft row over the live entry, unless either moved since it was read. */
  private async publishDraftRow(
    seed: Seed,
    entryId: string,
    draftRow: Record<string, any>,
    options?: PublishDraftOptions,
  ): Promise<void> {
    const draftTableName = this.getTableName(seed.slug, true)
    const liveTableName = this.getTableName(seed.slug)

    const draftVersion = draftRow['updated_at'] as number
    if (options?.ifMatch !== undefined && options.ifMatch !== draftVersion) {
      throw await this.drafts.draftSaveConflict(seed, entryId, options.ifMatch)
    }

    // The row read above is the one written below, so what the check approves is what goes live.
    if (options?.check) await options.check(await this.drafts.draftRowToData(seed, entryId, draftRow))

    const touchedSet = parseTouchedFields(draftRow)

    const { mRelBranches, mRelDraftIds } = await this.validatePublishDraftRelations(seed, draftRow, entryId)

    const rawSnapshot = draftRow['live_snapshot_at']
    const snapshotAt = typeof rawSnapshot === 'number' ? rawSnapshot : null

    // Compare-and-set. The comparison MUST live in the WHERE clauses: a SELECT-then-compare in
    // application code lets two concurrent publishes both pass the check before either writes.
    // The first statement claims the draft: it holds only while the draft is at the version read above and the
    // live row at the snapshot, and turns the version negative, a value no save writes. Every other statement
    // requires the claimed draft, so the live row can move and the draft go without invalidating the rest.
    const claim = this.database
      .prepare(`UPDATE ${draftTableName} SET updated_at = -updated_at WHERE entry_id = ? AND updated_at = ?
        AND EXISTS (SELECT 1 FROM ${liveTableName} WHERE id = ? AND (? IS NULL OR updated_at = ?)${activeClause(seed)})`)
      .bind(entryId, draftVersion, entryId, snapshotAt, snapshotAt)
    const guard: WriteGuard = {
      sql: `EXISTS (SELECT 1 FROM ${draftTableName} WHERE entry_id = ? AND updated_at = ?)`,
      bindings: [entryId, -draftVersion],
    }

    const copied = draftedColumns(seed, draftRow, touchedSet)
    const updateClauses = [...copied.map(({ column }) => `${column} = ?`), "status = 'published'", BUMP_VERSION_SQL]
    const updateSql = `UPDATE ${liveTableName} SET ${updateClauses.join(', ')} WHERE id = ? AND ${guard.sql}`
    const queryBindings = [...copied.map(({ value }) => value), this.clock.nowSeconds(), entryId, ...guard.bindings]

    const batchStmts: D1PreparedStatement[] = [claim]

    for (const branch of mRelBranches) {
      if (touchedSet.has(branch.alias)) {
        const targets = { [branch.alias]: mRelDraftIds.get(branch.alias) ?? [] }
        batchStmts.push(...this.statements.buildJunctionReplacements(seed.slug, entryId, [branch], targets, guard))
      }
      batchStmts.push(
        this.database
          .prepare(`DELETE FROM ${jDraftTable(seed.slug, branch.alias)} WHERE entry_id = ? AND ${guard.sql}`)
          .bind(entryId, ...guard.bindings),
      )
    }

    // The draft goes last: every statement above requires it. It is all one batch, so a publish the
    // database refuses leaves the live version and the draft as they were.
    batchStmts.push(
      this.database.prepare(updateSql).bind(...queryBindings),
      this.database.prepare(`DELETE FROM ${draftTableName} WHERE entry_id = ? AND updated_at = ?`).bind(entryId, -draftVersion),
    )

    const results = await this.database.batch(batchStmts)

    if ((results[results.length - 1].meta?.changes ?? 0) === 0) {
      throw await this.refusedPublish(seed, entryId, draftVersion, snapshotAt)
    }
  }

  /** Why the batch of {@link publishDraftRow} wrote nothing: the live entry is gone, or moved, or the draft did. */
  private async refusedPublish(
    seed: Seed,
    entryId: string,
    draftVersion: number,
    snapshotAt: number | null,
  ): Promise<EntryNotFoundError | DraftSaveConflictError | DraftConflictError> {
    const live = await this.database
      .prepare(`SELECT updated_at FROM ${this.getTableName(seed.slug)} WHERE id = ?${activeClause(seed)}`)
      .bind(entryId)
      .first<{ updated_at: number }>()

    if (!live) return new EntryNotFoundError(`No live entry ${entryId} in ${seed.slug}`)
    if (snapshotAt === null || live.updated_at === snapshotAt) {
      return this.drafts.draftSaveConflict(seed, entryId, draftVersion)
    }
    return new DraftConflictError({ seedSlug: seed.slug, entryId, snapshotAt, liveUpdatedAt: live.updated_at })
  }

  /**
   * Validates that every relation target referenced by a draft still exists, outside the Trash, before publish,
   * for both single-relation columns and multi-relation draft junction rows.
   *
   * @throws RelationTargetNotFoundError if any referenced target id is missing from its target seed's table or in the Trash.
   * @returns The multi-relation branches and their resolved (validated) draft target ids,
   *   so the caller can reuse them without re-querying the draft junction tables.
   */
  private async validatePublishDraftRelations(seed: Seed, draftRow: Record<string, unknown>, entryId: string) {
    const singles = singleRelBranches(seed).filter(branch => draftRow[branch.alias] != null)
    const mRelBranches = multiRelBranches(seed)
    const mRelDraftIds = new Map<string, string[]>()

    // The existence check is correlated to the draft rows instead of binding the ids in an `IN`
    // list, so a long list never reaches D1's bound-parameter limit.
    const statements = [
      ...singles.map(branch =>
        this.database
          .prepare(`SELECT 1 FROM content_${branch.targetSeed} WHERE id = ? AND deleted_at IS NULL LIMIT 1`)
          .bind(draftRow[branch.alias]),
      ),
      ...mRelBranches.map(branch =>
        this.database
          .prepare(
            `SELECT d.target_id, EXISTS(SELECT 1 FROM content_${branch.targetSeed} t WHERE t.id = d.target_id AND t.deleted_at IS NULL) AS found` +
            ` FROM ${jDraftTable(seed.slug, branch.alias)} d WHERE d.entry_id = ? ORDER BY d.position ASC`,
          )
          .bind(entryId),
      ),
    ]
    if (statements.length === 0) return { mRelBranches, mRelDraftIds }

    const results = await this.database.batch<Record<string, unknown>>(statements)

    // Results are read in branch order, then list order: that decides which missing target is reported.
    for (const [i, branch] of singles.entries()) {
      if (results[i].results.length === 0) {
        const value = draftRow[branch.alias]
        throw new RelationTargetNotFoundError({
          alias: branch.alias,
          targetSeed: branch.targetSeed!,
          value: typeof value === 'string' ? value : (JSON.stringify(value) ?? 'undefined'),
        })
      }
    }

    for (const [i, branch] of mRelBranches.entries()) {
      const rows = results[singles.length + i].results
      const missing = rows.find(row => !row.found)
      if (missing) {
        throw new RelationTargetNotFoundError({
          alias: branch.alias,
          targetSeed: branch.targetSeed!,
          value: String(missing.target_id),
        })
      }
      mRelDraftIds.set(branch.alias, rows.map(row => String(row.target_id)))
    }

    return { mRelBranches, mRelDraftIds }
  }
}
