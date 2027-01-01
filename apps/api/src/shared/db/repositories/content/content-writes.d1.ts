// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  EntryConflictError,
  EntryNotFoundError,
  RepositoryError,
  SlugConflictError,
  type BatchWrite,
  type BulkFieldUpdate,
  type IClock,
  type RepositoryOptions,
  type Seed,
} from '@beechcms/core'
import { BaseD1Repository } from '../base.repository.d1'
import { bulkFailureReason } from './bulk-failure'
import type { ContentLifecycle } from './content-lifecycle'
import type { ContentReads } from './content-reads.d1'
import type { EntryStatements } from './entry-statements.d1'

/** Writes of live entries: create, update, field mutations, batches and kanban moves. */
export class ContentWrites extends BaseD1Repository {
  constructor(
    database: D1Database,
    private readonly reads: ContentReads,
    private readonly statements: EntryStatements,
    private readonly lifecycle: ContentLifecycle,
    private readonly clock: IClock,
  ) {
    super(database)
  }

  /**
   * Creates a new entry: runs `beforeCreate` (which may transform the payload), inserts the
   * main row plus any multi-relation junction rows as a single batch, then runs `afterCreate`.
   *
   * @throws SlugConflictError if `slug` already exists for this seed.
   * @throws RepositoryError on any other database failure.
   * @remarks `afterCreate` runs after the batch has committed, so it cannot roll back the write.
   */
  async create(
    seed: Seed,
    id: string,
    slug: string,
    status: string,
    data: Record<string, any>,
    options?: RepositoryOptions
  ): Promise<void> {
    let payload = data

    if (this.lifecycle.hooks?.beforeCreate) {
      const result = await this.lifecycle.hooks.beforeCreate(payload, this.lifecycle.contextFor(seed, options?.actor))
      if (result) payload = result
    }

    try {
      if (await this.reads.existsSlug(seed, slug)) {
        throw new SlugConflictError(`Slug "${slug}" already exists for ${seed.slug}`)
      }

      const batchStmts = await this.statements.buildCreateStmts(seed, id, slug, status, payload)

      if (batchStmts.length === 1) {
        await batchStmts[0].run()
      } else {
        await this.database.batch(batchStmts)
      }
    } catch (error) {
      if (error instanceof SlugConflictError) throw error
      throw this.mapError(error, `create(${seed.slug})`)
    }

    // afterCreate gira DOPO il commit del batch: NON puo fare rollback.
    if (this.lifecycle.hooks?.afterCreate) {
      const entry = { id, slug, status, ...payload }
      await this.lifecycle.hooks.afterCreate(entry, this.lifecycle.contextFor(seed, options?.actor))
    }
  }

  /**
   * Partially updates an existing entry: runs `beforeUpdate`, applies main-row and
   * junction-table changes as a batch, then runs `afterUpdate`. A no-op payload (no scalar
   * fields, no multi-relation fields, no status change) returns without touching the database.
   *
   * @throws EntryNotFoundError if the entry does not exist or is in the Trash, also when it was trashed
   *   while this ran.
   * @throws EntryConflictError if `options.ifMatch` is set and the live row's `updated_at`
   *   no longer matches it.
   * @throws RepositoryError on any other database failure.
   * @remarks `afterUpdate` runs after the batch has committed, so it cannot roll back the write.
   */
  async update(
    seed: Seed,
    id: string,
    data: Record<string, any>,
    status?: string,
    options?: RepositoryOptions
  ): Promise<void> {
    let payload = data

    if (this.lifecycle.hooks?.beforeUpdate) {
      const result = await this.lifecycle.hooks.beforeUpdate(id, payload, this.lifecycle.contextFor(seed, options?.actor))
      if (result) payload = result
    }

    try {
      const payloadToUpdate = await this.changedFields(seed, id, payload)
      const { stmt, junctionUpdates } = await this.statements.buildUpdateMainStmt(seed, id, payloadToUpdate, status, options?.ifMatch)

      if (!stmt && junctionUpdates.length === 0) return

      // Past the early return there is always a main statement: a relation change also stamps `updated_at`.
      const mainStmt = stmt!
      const guard = this.statements.liveGuard(seed, id, options?.ifMatch)
      const junctionStmts = this.statements.buildJunctionReplacements(seed.slug, id, junctionUpdates, payload, guard)

      // The entry goes last: it moves the version the relation statements check.
      await this.runVersioned(seed, id, junctionStmts, mainStmt, options?.ifMatch)
    } catch (error) {
      if (error instanceof EntryNotFoundError || error instanceof EntryConflictError) throw error
      throw this.mapError(error, `update(${seed.slug}, ${id})`)
    }

    // afterUpdate gira DOPO il commit del batch: NON puo fare rollback.
    if (this.lifecycle.hooks?.afterUpdate) {
      const entry = { id, ...payload, ...(status ? { status } : {}) }
      await this.lifecycle.hooks.afterUpdate(entry, this.lifecycle.contextFor(seed, options?.actor))
    }
  }

  /** The fields of `payload` that differ from the stored entry. */
  private async changedFields(seed: Seed, id: string, payload: Record<string, any>): Promise<Record<string, any>> {
    // Best effort: without the stored row every field is written, and a missing entry surfaces on the write.
    const existing = await this.reads.findById(seed, id).catch(() => null)
    if (!existing) return payload

    return Object.fromEntries(
      Object.entries(payload).filter(
        ([key, value]) => !Object.hasOwn(existing, key) || JSON.stringify(value) !== JSON.stringify(existing[key]),
      ),
    )
  }

  /**
   * Runs the entry's `UPDATE` after the statements that depend on its version, as one batch.
   * @throws EntryNotFoundError or EntryConflictError if the `UPDATE` changes no row.
   */
  private async runVersioned(
    seed: Seed,
    id: string,
    dependentStmts: D1PreparedStatement[],
    mainStmt: D1PreparedStatement,
    ifMatch?: number,
  ): Promise<void> {
    const results = dependentStmts.length === 0
      ? [await mainStmt.run()]
      : await this.database.batch([...dependentStmts, mainStmt])
    if ((results[results.length - 1].meta?.changes ?? 0) === 0) {
      throw await this.reads.notFoundOrConflict(seed, id, ifMatch)
    }
  }

  /**
   * Atomically increments/decrements a numeric field in a single conditional `UPDATE`
   * (guarded by optional `min`/`max` bounds evaluated against the new value), avoiding
   * read-modify-write races.
   *
   * @throws RepositoryError if `fieldName` isn't a `number`-typed branch on `seed`, or if
   *   the conditional `UPDATE` affects zero rows (entry not found, or bound exceeded).
   */
  async mutateField(
    seed: Seed,
    id: string,
    fieldName: string,
    operation: { type: 'increment' | 'decrement'; value: number },
    options?: { min?: number; max?: number }
  ): Promise<{ newValue: number }> {
    try {
      const result = await this.statements.buildMutateFieldStmt(seed, id, fieldName, operation, options, 'mutateField').run()
      if (result.meta.changes === 0) {
        throw new RepositoryError(`Operazione atomica fallita: record non trovato o limite superato per ${fieldName}`)
      }

      const updated = await this.database.prepare(`SELECT ${fieldName} AS v FROM ${this.getTableName(seed.slug)} WHERE id = ?`).bind(id).first<{ v: number }>()
      return { newValue: updated!.v }
    } catch (error) {
      if (error instanceof RepositoryError) throw error
      throw this.mapError(error, `mutateField(${seed.slug}, ${id}, ${fieldName})`)
    }
  }

  /**
   * Executes a heterogeneous list of {@link BatchWrite} operations (create/update/mutateField)
   * as a single atomic `database.batch` call. Does not invoke lifecycle hooks — callers needing
   * hook side effects should use {@link create}/{@link update}/{@link mutateField} instead.
   * An update of an entry that does not exist or is in the Trash writes nothing, relations included.
   *
   * @throws RepositoryError if any operation references a non-numeric field for `mutateField`,
   *   or on any other database failure.
   */
  async runBatch(operations: BatchWrite[]): Promise<void> {
    if (operations.length === 0) return

    try {
      const stmts: D1PreparedStatement[] = []

      for (const op of operations) {
        if (op.kind === 'create') {
          stmts.push(...await this.statements.buildCreateStmts(op.seed, op.id, op.slug, op.status, op.data))
        } else if (op.kind === 'update') {
          const { stmt, junctionUpdates } = await this.statements.buildUpdateMainStmt(op.seed, op.id, op.data, op.status)
          if (stmt) stmts.push(stmt)
          stmts.push(...this.statements.buildJunctionReplacements(op.seed.slug, op.id, junctionUpdates, op.data, this.statements.liveGuard(op.seed, op.id)))
        } else if (op.kind === 'mutateField') {
          stmts.push(this.statements.buildMutateFieldStmt(op.seed, op.id, op.fieldName, op.operation, op.options, 'runBatch'))
        }
      }

      if (stmts.length === 1) await stmts[0].run()
      else if (stmts.length > 1) await this.database.batch(stmts)
    } catch (error) {
      if (error instanceof RepositoryError) throw error
      throw this.mapError(error, 'runBatch')
    }
  }

  /**
   * Applies the same set of field updates to each entry in turn. Per-id failures (not found, broken
   * relation target, unique conflict, anything else) are collected rather than aborting the operation.
   */
  async bulkUpdate(
    seed: Seed,
    ids: string[],
    fields: Record<string, BulkFieldUpdate>,
  ): Promise<{ updated: number; failed: Array<{ id: string; reason: string }> }> {
    let updated = 0
    const failed: Array<{ id: string; reason: string }> = []

    for (const id of ids) {
      try {
        const results = await this.database.batch(await this.statements.buildBulkUpdateStmts(seed, id, fields))
        if ((results[0].meta?.changes ?? 0) === 0) {
          throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)
        }
        updated++
      } catch (err) {
        const context = `bulkUpdate(${seed.slug}, ${id})`
        const isMissingTarget = err instanceof Error && /FOREIGN KEY constraint failed/i.test(err.message)
        const error = err instanceof EntryNotFoundError ? err : this.mapError(err, context)
        failed.push({ id, reason: isMissingTarget ? `relation-target-not-found:${id}` : bulkFailureReason(error, context) })
      }
    }

    return { updated, failed }
  }

  /**
   * Updates an entry's field values (optional) and its kanban board position atomically in one
   * batch: an optional main-row/junction update via {@link EntryStatements.buildUpdateMainStmt}, plus an upsert
   * into `kanban_positions` keyed on `(seed_slug, entry_id, axis_branch_id)`.
   *
   * @param patch Field changes to apply alongside the drag/drop, or `null` if only position changed.
   * @param position Opaque fractional-index (or similar) position value used for ordering within the axis bucket.
   * @param axisBranchId Identifies which branch/column axis this position is relative to (e.g. status column).
   * @param ctx.ifMatch Optimistic concurrency guard for `patch`: the `updated_at` the caller read
   *   `patch` from (e.g. a tag swap computed against `current`). When `patch` is non-null and this
   *   is set, the main-row `UPDATE` only applies if the live row's `updated_at` still matches.
   * @remarks Unlike {@link create}/{@link update}, this method does not invoke `beforeUpdate`/`afterUpdate`
   *   lifecycle hooks — the `_ctx.actor` parameter is currently unused. Kanban drag-and-drop writes
   *   therefore bypass hook-based side effects (e.g. audit logging) that `update()` would trigger.
   * @throws EntryConflictError if `patch` is non-null, `ctx.ifMatch` is set, and the live row's
   *   `updated_at` no longer matches it — e.g. two concurrent tag-column moves reading the same
   *   `current` snapshot and racing to write their own swap.
   */
  async updateWithKanbanPosition(
    seed: Seed,
    id: string,
    patch: Record<string, unknown> | null,
    position: string,
    axisBranchId: string,
    ctx: { actor: string; ifMatch?: number },
  ): Promise<{ success: boolean }> {
    try {
      const update = patch ? await this.statements.buildUpdateMainStmt(seed, id, patch, undefined, ctx.ifMatch) : null
      const mainStmt = update?.stmt ?? null
      // Without an entry write there is no version to check: the move only reorders the card.
      const guard = mainStmt ? this.statements.liveGuard(seed, id, ctx.ifMatch) : undefined

      const relatedStmts = [
        ...(update ? this.statements.buildJunctionReplacements(seed.slug, id, update.junctionUpdates, patch!, guard) : []),
        this.database.prepare(`
          INSERT INTO kanban_positions (seed_slug, entry_id, axis_branch_id, position, updated_at)
          ${guard ? `SELECT ?, ?, ?, ?, ? WHERE ${guard.sql}` : 'VALUES (?, ?, ?, ?, ?)'}
          ON CONFLICT(seed_slug, entry_id, axis_branch_id)
            DO UPDATE SET position = excluded.position, updated_at = excluded.updated_at
        `).bind(seed.slug, id, axisBranchId, position, this.clock.nowSeconds(), ...(guard?.bindings ?? [])),
      ]

      if (mainStmt) await this.runVersioned(seed, id, relatedStmts, mainStmt, ctx.ifMatch)
      else await this.database.batch(relatedStmts)

      return { success: true }
    } catch (error) {
      if (error instanceof EntryNotFoundError || error instanceof EntryConflictError) throw error
      throw this.mapError(error, `updateWithKanbanPosition(${seed.slug}, ${id})`)
    }
  }
}
