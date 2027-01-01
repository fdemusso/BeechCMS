// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  EntryConflictError,
  EntryNotFoundError,
  EntryReferencedError,
  SlugConflictError,
  activeClause,
  fromTrashedSlug,
  toTrashedSlug,
  type BulkDeleteResult,
  type IClock,
  type IDeletionLedger,
  type PurgeOptions,
  type PurgeResult,
  type RepositoryOptions,
  type Seed,
} from '@beechcms/core'
import { BaseD1Repository } from '../base.repository.d1'
import { findBlockingPaths, findReferences, heldIdsSql, type BlockingPath } from '../purge-references.d1'
import { bulkFailureReason } from './bulk-failure'
import type { ContentLifecycle } from './content-lifecycle'
import type { ContentReads } from './content-reads.d1'
import type { EntryCodec } from './entry-codec'
import { BUMP_VERSION_SQL } from './entry-sql'

/** The Trash: moving entries into it, taking them back, erasing them, and its retention. */
export class ContentTrash extends BaseD1Repository {
  constructor(
    database: D1Database,
    private readonly codec: EntryCodec,
    private readonly reads: ContentReads,
    private readonly lifecycle: ContentLifecycle,
    private readonly clock: IClock,
    private readonly deletionLedger?: IDeletionLedger,
  ) {
    super(database)
  }

  /**
   * Reversible delete: stamps `deleted_at` from the clock, renames the slug with `toTrashedSlug`
   * and returns the row as it was. Runs `beforeDelete`/`afterDelete`.
   */
  async softDelete(seed: Seed, id: string, options?: RepositoryOptions): Promise<{ row: Record<string, any> }> {
    if (this.lifecycle.hooks?.beforeDelete) {
      await this.lifecycle.hooks.beforeDelete(id, this.lifecycle.contextFor(seed, options?.actor))
    }

    let row: Record<string, any>
    try {
      const tableName = this.getTableName(seed.slug)

      const entryRow = await this.database
        .prepare(`SELECT * FROM ${tableName} WHERE id = ? AND deleted_at IS NULL`)
        .bind(id)
        .first()

      if (!entryRow) throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)

      const deletedAtMs = this.clock.now()
      const trashed = await this.database
        .prepare(`UPDATE ${tableName} SET deleted_at = ?, slug = ? WHERE id = ? AND deleted_at IS NULL`)
        .bind(Math.floor(deletedAtMs / 1000), toTrashedSlug(entryRow.slug as string, deletedAtMs), id)
        .run()
      // Another request trashed it first: that one runs the hooks and reports the deletion.
      if (trashed.meta.changes === 0) throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)

      row = await this.codec.rowToData(seed, entryRow, { tolerateUnreadable: true })
    } catch (error) {
      if (error instanceof EntryNotFoundError) throw error
      throw this.mapError(error, `softDelete(${seed.slug}, ${id})`)
    }

    // afterDelete runs after the commit: it cannot roll the write back.
    if (this.lifecycle.hooks?.afterDelete) {
      await this.lifecycle.hooks.afterDelete(id, this.lifecycle.contextFor(seed, options?.actor))
    }

    return { row }
  }

  /**
   * Clears `deleted_at` and puts back the original slug. Auto-renames the slug in `catch` when it
   * was reassigned to a live entry while this one sat in the Trash (feature brief §4 — no
   * confirmation round-trip).
   */
  async restore(seed: Seed, id: string, options?: RepositoryOptions): Promise<{ row: Record<string, any> }> {
    const tableName = this.getTableName(seed.slug)
    const entryRow = await this.database
      .prepare(`SELECT * FROM ${tableName} WHERE id = ? AND deleted_at IS NOT NULL`)
      .bind(id)
      .first()

    if (!entryRow) throw new EntryNotFoundError(`Trashed entry ${id} not found in ${seed.slug}`)

    const originalSlug = fromTrashedSlug(entryRow.slug as string)
    const leaveTrash = async (slug: string): Promise<void> => {
      const restored = await this.database
        .prepare(`UPDATE ${tableName} SET deleted_at = NULL, slug = ?, ${BUMP_VERSION_SQL} WHERE id = ? AND deleted_at IS NOT NULL`)
        .bind(slug, this.clock.nowSeconds(), id)
        .run()
      // Purged, or already restored, since the read above.
      if (restored.meta.changes === 0) throw new EntryNotFoundError(`Trashed entry ${id} not found in ${seed.slug}`)
      entryRow.slug = slug
    }

    try {
      await leaveTrash(originalSlug)
    } catch (error) {
      if (error instanceof EntryNotFoundError) throw error
      // The slug was reassigned to a live entry while this one sat in the Trash. The slug is a
      // system detail, not a decision to hand back to the user (feature brief §5): rename and
      // continue rather than answering 409.
      const conflict = this.mapError(error, `restore(${seed.slug}, ${id})`)
      if (!(conflict instanceof SlugConflictError)) throw conflict

      try {
        await leaveTrash(`${originalSlug}-restored-${id.slice(0, 8)}`)
      } catch (retryError) {
        if (retryError instanceof EntryNotFoundError) throw retryError
        // SQLite reports one violated index at a time: a unique field may still collide after the rename.
        throw this.mapError(retryError, `restore(${seed.slug}, ${id})`)
      }
    }

    entryRow.deleted_at = null
    return { row: await this.codec.rowToData(seed, entryRow) }
  }

  /**
   * Irreversible erasure: runs `beforeDelete`, reads the row, appends the ledger event, deletes
   * the row (junction and `_drafts` rows follow via ON DELETE CASCADE), runs `afterDelete`.
   * R2 media deletion is NOT performed here — the caller owns it.
   *
   * The ledger write happens BEFORE the delete commits, not after: a ledger failure must leave
   * the row intact so the caller can retry the purge, rather than erasing data that a restore
   * could silently bring back with nothing recorded to reconcile it (#470). If the ledger write
   * lands but the delete then fails, the row survives with its erasure already recorded — a
   * retry (or `reconcilePurgesHandler`) finishes the job, since the ledger is the source of truth.
   *
   * An entry restored while this ran is kept, and its ledger event withdrawn: nothing was erased, and
   * reconciliation would otherwise erase it later.
   */
  async purge(seed: Seed, id: string, options?: PurgeOptions): Promise<PurgeResult> {
    return this.purgeEntry(seed, id, () => findBlockingPaths(this.database, this.getTableName(seed.slug)), options)
  }

  private async purgeEntry(
    seed: Seed,
    id: string,
    blockingPaths: () => Promise<BlockingPath[]>,
    options?: PurgeOptions,
  ): Promise<PurgeResult> {
    if (this.lifecycle.hooks?.beforeDelete) {
      await this.lifecycle.hooks.beforeDelete(id, this.lifecycle.contextFor(seed, options?.actor))
    }

    const tableName = this.getTableName(seed.slug)
    const ifMatch = options?.ifMatch
    // Trashed-only by default; 'any' lets reconciliation re-erase a row a DB restore made live.
    const purgeable = `id = ?${activeClause(seed, options?.trashed ?? 'trashed')}`

    const row = await this.readPurgeable(seed, id, purgeable, ifMatch)

    // Before the ledger: an erasure recorded for a delete the database refuses would be replayed by
    // reconciliation on an entry that was never erased.
    const references = await findReferences(this.database, await blockingPaths(), tableName, id)
    if (references.length > 0) {
      const summary = references.map(({ field, total }) => `${total} in '${field}'`).join(', ')
      throw new EntryReferencedError(`Entry ${id} of ${seed.slug} is still referenced: ${summary}`, references)
    }

    // The ledger write is awaited and NOT swallowed: an erasure a restore could undo is worse
    // than a failed request, because nothing downstream would ever notice.
    let ledgerWritten = false
    if (this.deletionLedger) {
      await this.deletionLedger.append({
        seedSlug: seed.slug,
        entryId: id,
        entrySlug: (row.slug as string) ?? null,
        purgedAt: this.clock.nowSeconds(),
        actorId: options?.actor?.id ?? null,
        reason: 'purge',
      })
      ledgerWritten = true
    }

    let erased: boolean
    try {
      // Junction rows and the _drafts row follow via ON DELETE CASCADE (ddl.ts).
      const isVersioned = ifMatch !== undefined
      const deleted = await this.database
        .prepare(`DELETE FROM ${tableName} WHERE ${purgeable}${isVersioned ? ' AND updated_at = ?' : ''}`)
        .bind(id, ...(isVersioned ? [ifMatch] : []))
        .run()
      erased = deleted.meta.changes > 0
    } catch (error) {
      throw this.mapError(error, `purge(${seed.slug}, ${id})`)
    }

    if (!erased) {
      // A row still there was restored meanwhile. One that is gone was erased by another purge, whose event stays.
      if (this.deletionLedger && (await this.reads.exists(seed, id, { trashed: 'any' }))) {
        await this.deletionLedger.withdraw(seed.slug, id)
      }
      throw await this.reads.notFoundOrConflict(seed, id, ifMatch, 'any')
    }

    if (this.lifecycle.hooks?.afterDelete) {
      await this.lifecycle.hooks.afterDelete(id, this.lifecycle.contextFor(seed, options?.actor))
    }

    return { row, ledgerWritten }
  }

  /**
   * The entry a purge is about to erase, as it was stored.
   * @throws EntryNotFoundError or EntryConflictError if it is not purgeable, or not at `ifMatch`.
   */
  private async readPurgeable(seed: Seed, id: string, purgeable: string, ifMatch?: number): Promise<Record<string, any>> {
    try {
      const entryRow = await this.database
        .prepare(`SELECT * FROM ${this.getTableName(seed.slug)} WHERE ${purgeable}`)
        .bind(id)
        .first()

      if (!entryRow) {
        // Restoring an entry moves its version: a caller that read it in the Trash gets a conflict, not a 404.
        const moved = ifMatch !== undefined && (await this.reads.getEntryVersion(seed, id)) !== ifMatch
        throw await this.reads.notFoundOrConflict(seed, id, moved ? ifMatch : undefined)
      }
      // Checked before the ledger only: once the erasure is recorded the delete must follow, or reconciliation
      // would later erase an entry that was kept.
      if (ifMatch !== undefined && entryRow.updated_at !== ifMatch) {
        throw await this.reads.notFoundOrConflict(seed, id, ifMatch, 'any')
      }

      return await this.codec.rowToData(seed, entryRow, { tolerateUnreadable: true })
    } catch (error) {
      if (error instanceof EntryNotFoundError || error instanceof EntryConflictError) throw error
      throw this.mapError(error, `purge(${seed.slug}, ${id})`)
    }
  }

  /** `restore` applied per id. Never partially fails the batch: each id reports its own outcome. */
  async bulkRestore(seed: Seed, ids: string[], options?: RepositoryOptions): Promise<BulkDeleteResult> {
    const succeeded: string[] = []
    const failed: Array<{ id: string; reason: string }> = []

    for (const id of ids) {
      try {
        await this.restore(seed, id, options)
        succeeded.push(id)
      } catch (error) {
        failed.push({ id, reason: bulkFailureReason(error, `bulkRestore(${seed.slug}, ${id})`) })
      }
    }

    return { succeeded, failed }
  }

  /** `purge` applied per id. Returns the purged rows so the caller can collect R2 media keys. */
  async bulkPurge(seed: Seed, ids: string[], options?: RepositoryOptions): Promise<BulkDeleteResult & { rows: Record<string, any>[] }> {
    const succeeded: string[] = []
    const failed: BulkDeleteResult['failed'] = []
    const rows: Record<string, any>[] = []
    // The schema does not change inside a batch: one read keeps the subrequest count flat.
    let paths: Promise<BlockingPath[]> | undefined
    const blockingPaths = () => (paths ??= findBlockingPaths(this.database, this.getTableName(seed.slug)))

    for (const id of ids) {
      try {
        const { row } = await this.purgeEntry(seed, id, blockingPaths, options)
        succeeded.push(id)
        rows.push(row)
      } catch (error) {
        failed.push({
          id,
          reason: bulkFailureReason(error, `bulkPurge(${seed.slug}, ${id})`),
          ...(error instanceof EntryReferencedError ? { references: error.references } : {}),
        })
      }
    }

    return { succeeded, failed, rows }
  }

  /**
   * Pure query, no side effects: ids of trashed entries whose retention window has elapsed,
   * oldest deletion first. `retentionDays` is the effective value; `0` = never purge.
   * Called by the retention sweep.
   */
  async findExpiredByRetention(seed: Seed, retentionDays: number, now: number, limit: number): Promise<string[]> {
    if (retentionDays <= 0 || limit <= 0) return []

    const tableName = this.getTableName(seed.slug)
    const cutoff = now - retentionDays * 86400
    const notReferenced = (await findBlockingPaths(this.database, tableName))
      .map((path) => ` AND id NOT IN (${heldIdsSql(path, tableName)})`)
      .join('')
    const { results } = await this.database
      .prepare(
        `SELECT id FROM ${tableName} WHERE deleted_at IS NOT NULL AND deleted_at <= ?${notReferenced} ORDER BY deleted_at ASC LIMIT ?`,
      )
      .bind(cutoff, limit)
      .all<{ id: string }>()

    return (results ?? []).map(r => r.id)
  }
}
