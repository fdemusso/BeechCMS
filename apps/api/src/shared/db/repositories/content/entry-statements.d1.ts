// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  RepositoryError,
  VALUE_LIST_SQL,
  activeClause,
  activeCondition,
  junctionTableName,
  valueListParam,
  type Branch,
  type BulkFieldUpdate,
  type IClock,
  type Seed,
} from '@beechcms/core'
import { BaseD1Repository } from '../base.repository.d1'
import type { ColumnWrite, EntryCodec } from './entry-codec'
import { BUMP_VERSION_SQL, jDraftTable, multiRelBranches, toEpochSeconds, type WriteGuard } from './entry-sql'

/** Builds the statements that write an entry and its relations. It runs none of them: the caller batches them. */
export class EntryStatements extends BaseD1Repository {
  constructor(
    database: D1Database,
    private readonly codec: EntryCodec,
    private readonly clock: IClock,
  ) {
    super(database)
  }

  /**
   * Builds the `INSERT` statement for an entry's main table row. Multi-relation branch
   * values are skipped (they're written as separate junction-table inserts by the caller).
   */
  private async buildCreateMainStmt(
    seed: Seed,
    id: string,
    slug: string,
    status: string,
    data: Record<string, any>
  ): Promise<D1PreparedStatement> {
    const tableName = this.getTableName(seed.slug)
    const columnNames = ['id', 'slug', 'status']
    const placeholders = ['?', '?', '?']
    const queryBindings: unknown[] = [id, slug, status]

    for (const { column, value } of await this.codec.presentColumns(seed, data)) {
      columnNames.push(column)
      placeholders.push('?')
      queryBindings.push(value)
    }

    const nowEpoch = this.clock.nowSeconds()
    columnNames.push('created_at', 'updated_at')
    placeholders.push('?', '?')
    queryBindings.push(toEpochSeconds(data.created_at, nowEpoch), toEpochSeconds(data.updated_at, nowEpoch))

    const mainSql = `INSERT INTO ${tableName} (${columnNames.join(', ')}) VALUES (${placeholders.join(', ')})`
    return this.database.prepare(mainSql).bind(...queryBindings)
  }

  /** The statements that create an entry: its main row first, then its junction rows. */
  async buildCreateStmts(
    seed: Seed,
    id: string,
    slug: string,
    status: string,
    data: Record<string, any>
  ): Promise<D1PreparedStatement[]> {
    const stmts = [await this.buildCreateMainStmt(seed, id, slug, status, data)]
    for (const branch of multiRelBranches(seed)) {
      const value = data[branch.alias]
      if (Array.isArray(value)) stmts.push(...this.buildJunctionInserts(seed.slug, id, branch.alias, value))
    }
    return stmts
  }

  /**
   * Builds the `UPDATE` statement for an entry's main table row from whichever branch
   * aliases are present in `data` (partial update — absent keys are left untouched). It never
   * writes an entry in the Trash.
   * Multi-relation branches present in `data` are returned as `junctionUpdates` instead
   * of being included in the SQL, since they require separate delete+insert statements.
   *
   * @returns `stmt: null` when there is nothing to update on the main row (no scalar
   *   fields and no `status` change) even if junction updates are still needed.
   */
  async buildUpdateMainStmt(
    seed: Seed,
    id: string,
    data: Record<string, any>,
    status?: string,
    ifMatch?: number
  ): Promise<{ stmt: D1PreparedStatement | null; junctionUpdates: Branch[] }> {
    const tableName = this.getTableName(seed.slug)
    const updateClauses: string[] = []
    const queryBindings: unknown[] = []

    if (status) {
      updateClauses.push('status = ?')
      queryBindings.push(status)
    }

    if (data.slug) {
      updateClauses.push('slug = ?')
      queryBindings.push(data.slug)
    }

    for (const { column, value } of await this.codec.presentColumns(seed, data)) {
      updateClauses.push(`${column} = ?`)
      queryBindings.push(value)
    }

    const junctionUpdates = multiRelBranches(seed).filter(b => Object.hasOwn(data, b.alias))

    if (updateClauses.length === 0 && junctionUpdates.length === 0) {
      return { stmt: null, junctionUpdates: [] }
    }

    updateClauses.push(BUMP_VERSION_SQL)
    queryBindings.push(this.clock.nowSeconds())

    // The entry may have been trashed since the caller read it.
    let whereSql = `WHERE id = ?${activeClause(seed)}`
    queryBindings.push(id)

    if (ifMatch !== undefined) {
      whereSql += ' AND updated_at = ?'
      queryBindings.push(ifMatch)
    }

    const mainSql = `UPDATE ${tableName} SET ${updateClauses.join(', ')} ${whereSql}`

    return {
      stmt: this.database.prepare(mainSql).bind(...queryBindings),
      junctionUpdates
    }
  }

  /** Builds one `INSERT` per target id into a live multi-relation junction table, preserving array order via `position`. */
  private buildJunctionInserts(
    seedSlug: string,
    parentId: string,
    branchAlias: string,
    targetIds: string[],
    guard?: WriteGuard,
  ): D1PreparedStatement[] {
    const jt = junctionTableName(seedSlug, branchAlias)
    const source = guard ? `SELECT ?, ?, ? WHERE ${guard.sql}` : 'VALUES (?, ?, ?)'
    return targetIds.map((targetId, i) =>
      this.database
        .prepare(`INSERT INTO ${jt} (parent_id, target_id, position) ${source}`)
        .bind(parentId, targetId, i, ...(guard?.bindings ?? [])),
    )
  }

  /** Replaces the live junction rows of each branch with the targets `data` carries for it. */
  buildJunctionReplacements(
    seedSlug: string,
    parentId: string,
    branches: Branch[],
    data: Record<string, unknown>,
    guard?: WriteGuard,
  ): D1PreparedStatement[] {
    return branches.flatMap(branch => [
      this.database
        .prepare(`DELETE FROM ${junctionTableName(seedSlug, branch.alias)} WHERE parent_id = ?${guard ? ` AND ${guard.sql}` : ''}`)
        .bind(parentId, ...(guard?.bindings ?? [])),
      ...this.buildJunctionInserts(seedSlug, parentId, branch.alias, (data[branch.alias] ?? []) as string[], guard),
    ])
  }

  /** Builds one `INSERT` per target id into a draft multi-relation junction table, preserving array order via `position`. */
  buildDraftJunctionReplacement(
    seedSlug: string,
    entryId: string,
    branchAlias: string,
    targetIds: string[],
    guard?: WriteGuard,
  ): D1PreparedStatement[] {
    const jdt = jDraftTable(seedSlug, branchAlias)
    const source = guard ? `SELECT ?, ?, ? WHERE ${guard.sql}` : 'VALUES (?, ?, ?)'
    return [
      this.database
        .prepare(`DELETE FROM ${jdt} WHERE entry_id = ?${guard ? ` AND ${guard.sql}` : ''}`)
        .bind(entryId, ...(guard?.bindings ?? [])),
      ...targetIds.map((targetId, i) =>
        this.database
          .prepare(`INSERT INTO ${jdt} (entry_id, target_id, position) ${source}`)
          .bind(entryId, targetId, i, ...(guard?.bindings ?? [])),
      ),
    ]
  }

  /** Holds only while the entry is outside the Trash and, when `updatedAt` is given, still at that version. */
  liveGuard(seed: Seed, id: string, updatedAt?: number): WriteGuard {
    const isVersioned = updatedAt !== undefined
    return {
      sql: `EXISTS (SELECT 1 FROM ${this.getTableName(seed.slug)} WHERE id = ?${activeClause(seed)}${isVersioned ? ' AND updated_at = ?' : ''})`,
      bindings: isVersioned ? [id, updatedAt] : [id],
    }
  }

  /**
   * Builds the junction-table statements for one array-typed {@link BulkFieldUpdate}:
   * `array_replace` (delete-all + reinsert), `array_add` (append via `INSERT OR IGNORE`
   * with position computed from current max), or `array_remove` (targeted delete).
   * Returns an empty array for a no-op (e.g. `array_remove` with an empty value list).
   *
   * Every statement carries an `EXISTS` guard against the live row in `tableName` (mirroring
   * the main-row `activeClause`), so a batch that also contains a zero-change main `UPDATE`
   * (trashed/missing id) can never commit a junction write for it — see #467.
   */
  private buildBulkArrayStmts(seed: Seed, tableName: string, id: string, alias: string, update: BulkFieldUpdate): D1PreparedStatement[] {
    const jt = junctionTableName(seed.slug, alias)
    const stmts: D1PreparedStatement[] = []
    const liveCondition = activeCondition(seed, 'active')
    const existsGuard = liveCondition ? `EXISTS (SELECT 1 FROM ${tableName} WHERE id = ? AND ${liveCondition})` : ''
    // DELETE already has a WHERE clause to extend with AND; INSERT ... SELECT has none, so it
    // needs its own WHERE — appending "AND EXISTS(...)" there would silently fold into the
    // `position` result column instead of filtering rows.
    const deleteGuard = existsGuard ? ` AND ${existsGuard}` : ''
    const insertGuard = existsGuard ? ` WHERE ${existsGuard}` : ''
    const guardBind = existsGuard ? [id] : []

    if (update.kind === 'array_replace') {
      const deleteStmt = this.database
        .prepare(`DELETE FROM ${jt} WHERE parent_id = ?${deleteGuard}`)
        .bind(id, ...guardBind)
      const insertStmts = update.value.map((v, i) =>
        this.database
          .prepare(`INSERT INTO ${jt} (parent_id, target_id, position) SELECT ?, ?, ?${insertGuard}`)
          .bind(id, v, i, ...guardBind)
      )
      stmts.push(deleteStmt, ...insertStmts)
    } else if (update.kind === 'array_add') {
      for (const targetId of update.value) {
        stmts.push(
          this.database
            .prepare(
              `INSERT OR IGNORE INTO ${jt} (parent_id, target_id, position) SELECT ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM ${jt} WHERE parent_id = ?)${insertGuard}`,
            )
            .bind(id, targetId, id, ...guardBind),
        )
      }
    } else if (update.kind === 'array_remove' && update.value.length > 0) {
      stmts.push(
        this.database
          .prepare(`DELETE FROM ${jt} WHERE parent_id = ? AND target_id IN ${VALUE_LIST_SQL}${deleteGuard}`)
          .bind(id, valueListParam(update.value), ...guardBind),
      )
    }
    return stmts
  }

  /**
   * The statements of a bulk field update on one entry: a main-table `UPDATE` for `set`-kind fields, always
   * first, plus any junction statements for array-kind fields.
   */
  async buildBulkUpdateStmts(
    seed: Seed,
    id: string,
    fields: Record<string, BulkFieldUpdate>,
  ): Promise<D1PreparedStatement[]> {
    const tableName = this.getTableName(seed.slug)
    const setClauses: string[] = [BUMP_VERSION_SQL]
    const setBindings: unknown[] = [this.clock.nowSeconds()]
    const junctionStmts: D1PreparedStatement[] = []

    for (const [alias, update] of Object.entries(fields)) {
      if (update.kind !== 'set') {
        junctionStmts.push(...this.buildBulkArrayStmts(seed, tableName, id, alias, update))
        continue
      }
      const branch = seed.branches.find(b => b.alias === alias)
      const columns: ColumnWrite[] = branch
        ? await this.codec.protectedColumns(branch, update.value)
        : [{ column: alias, value: update.value as string }]
      for (const { column, value } of columns) {
        setClauses.push(`${column} = ?`)
        setBindings.push(value)
      }
    }

    return [
      this.database
        // A bulk edit must never resurrect or mutate a trashed row.
        .prepare(`UPDATE ${tableName} SET ${setClauses.join(', ')} WHERE id = ?${activeClause(seed)}`)
        .bind(...setBindings, id),
      ...junctionStmts,
    ]
  }

  /** Conditional `UPDATE` that adds a signed delta to a numeric field, bounded by `min`/`max` on the new value. */
  buildMutateFieldStmt(
    seed: Seed,
    id: string,
    fieldName: string,
    operation: { type: 'increment' | 'decrement'; value: number },
    bounds: { min?: number; max?: number } | undefined,
    caller: string,
  ): D1PreparedStatement {
    const branch = seed.branches.find(b => b.alias === fieldName)
    if (!branch || branch.type !== 'number') {
      throw new RepositoryError(`${caller}: '${fieldName}' non e un campo numerico di ${seed.slug}`)
    }

    const delta = operation.type === 'increment' ? operation.value : -operation.value
    let sql = `UPDATE ${this.getTableName(seed.slug)} SET ${fieldName} = ${fieldName} + ?, ${BUMP_VERSION_SQL} WHERE id = ?${activeClause(seed)}`
    const params: Array<string | number> = [delta, this.clock.nowSeconds(), id]
    if (bounds?.min !== undefined) { sql += ` AND ${fieldName} + ? >= ?`; params.push(delta, bounds.min) }
    if (bounds?.max !== undefined) { sql += ` AND ${fieldName} + ? <= ?`; params.push(delta, bounds.max) }
    return this.database.prepare(sql).bind(...params)
  }
}
