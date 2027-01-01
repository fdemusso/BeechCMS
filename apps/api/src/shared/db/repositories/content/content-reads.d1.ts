// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  EntryConflictError,
  EntryNotFoundError,
  RepositoryError,
  VALUE_LIST_SQL,
  activeClause,
  buildSelectQuery,
  isMultiRelation,
  junctionTableName,
  resolveClassification,
  valueListParam,
  type Branch,
  type ParameterizedQuery,
  type Seed,
  type SelectOptions,
  type TrashedMode,
} from '@beechcms/core'
import { BaseD1Repository } from '../base.repository.d1'
import type { EntryCodec } from './entry-codec'
import { multiRelBranches } from './entry-sql'

/** Reads of live entries: pages, single entries, facets, existence and versions. */
export class ContentReads extends BaseD1Repository {
  constructor(
    database: D1Database,
    private readonly codec: EntryCodec,
  ) {
    super(database)
  }

  /**
   * Fetches multi-relation arrays for a single entry and attaches them to `data`.
   *
   * @param seed The seed schema definition.
   * @param entryId Id of the entry to fetch relation targets for.
   * @param data Mutated in place: one array property per multi-relation branch alias.
   */
  private async attachMultiRelations(
    seed: Seed,
    entryId: string,
    data: Record<string, any>,
  ): Promise<void> {
    const branches = multiRelBranches(seed)
    if (branches.length === 0) return

    const stmts = branches.map(b =>
      this.database
        .prepare(`SELECT target_id FROM ${junctionTableName(seed.slug, b.alias)} WHERE parent_id = ? ORDER BY position ASC`)
        .bind(entryId),
    )

    const results = await this.database.batch(stmts)
    for (let i = 0; i < branches.length; i++) {
      data[branches[i].alias] = (results[i].results ?? []).map((r: any) => r.target_id)
    }
  }

  /**
   * Builds one junction-table statement per multi-relation branch, selecting the rows whose
   * `parent_id` falls within the page defined by `idQuery` (the page selection re-projected to
   * ids only). Using a subquery instead of a bound `IN (?, ...)` id list keeps the statements
   * eligible for the same batch as the page query and avoids D1's bound-parameter limit.
   *
   * The subquery is wrapped in `SELECT id FROM (...)` because `kanbanOrder` projections carry an
   * extra `kp.position` column, and `IN` requires a single-column subselect.
   */
  private multiRelStatements(
    seed: Seed,
    branches: Branch[],
    idQuery: ParameterizedQuery,
  ): D1PreparedStatement[] {
    return branches.map(b =>
      this.database
        .prepare(
          `SELECT parent_id, target_id FROM ${junctionTableName(seed.slug, b.alias)}` +
          ` WHERE parent_id IN (SELECT id FROM (${idQuery.sql}))` +
          ` ORDER BY position ASC`,
        )
        .bind(...idQuery.bindings),
    )
  }

  /**
   * Groups junction rows by parent and attaches them to the entries: one array property per
   * multi-relation branch alias, per entry. `relResults[i]` must correspond to `branches[i]`.
   *
   * @param entries Mutated in place.
   */
  private attachMultiRelationRows(
    branches: Branch[],
    relResults: D1Result[],
    entries: Record<string, any>[],
  ): void {
    for (let i = 0; i < branches.length; i++) {
      const branch = branches[i]
      const byParent = new Map<string, string[]>()
      for (const row of relResults[i].results ?? []) {
        const r = row as Record<string, unknown>
        const pid = r.parent_id as string
        let targets = byParent.get(pid)
        if (!targets) {
          targets = []
          byParent.set(pid, targets)
        }
        targets.push(r.target_id as string)
      }
      for (const entry of entries) {
        entry[branch.alias] = byParent.get(entry.id) ?? []
      }
    }
  }

  /**
   * Finds multiple entries for a given seed table based on the provided query options.
   * Executes a single batch (one D1 round-trip) containing:
   * 1. A selection query to retrieve the items for the current page (with columns, limits, offsets, and ordering).
   * 2. A count query (using `isCount: true`) to retrieve the total number of matched items matching the same filters.
   * 3. One junction-table query per multi-relation branch, scoped to the page via an id subquery.
   *
   * @param seed The seed schema definition.
   * @param options Filtering, search, ordering, and pagination options.
   * @returns An object containing the list of serialized entries and the total count of matched items.
   * @throws RepositoryError if the database batch execution fails.
   */
  async findMany(
    seed: Seed,
    options: SelectOptions
  ): Promise<{ items: Record<string, any>[]; total: number }> {
    try {
      const processedOptions = await this.codec.withBlindIndexFilters(seed, options)
      const { sql, bindings } = buildSelectQuery(seed, processedOptions)
      const { sql: countSql, bindings: countBindings } = buildSelectQuery(seed, {
        ...processedOptions,
        isCount: true,
      })

      const branches = multiRelBranches(seed)
      const relStmts = branches.length > 0
        ? this.multiRelStatements(seed, branches, buildSelectQuery(seed, { ...processedOptions, fields: ['id'] }))
        : []

      const [batchResults, totalCountResult, ...relResults] = await this.database.batch([
        this.database.prepare(sql).bind(...bindings),
        this.database.prepare(countSql).bind(...countBindings),
        ...relStmts,
      ])

      const contentEntries = await Promise.all((batchResults.results || []).map(row => this.codec.rowToData(seed, row as Record<string, unknown>)))
      const totalEntriesCount = (totalCountResult.results?.[0] as any)?.total || 0

      this.attachMultiRelationRows(branches, relResults, contentEntries)

      return { items: contentEntries, total: totalEntriesCount }
    } catch (error) {
      throw this.mapError(error, `findMany(${seed.slug})`)
    }
  }

  /**
   * Fetches a single entry by id, including its multi-relation arrays.
   * @throws EntryNotFoundError if no row with `id` exists in the seed's table.
   * @throws RepositoryError on any other database failure.
   */
  async findById(seed: Seed, id: string, options?: { trashed?: TrashedMode }): Promise<Record<string, any>> {
    try {
      const tableName = this.getTableName(seed.slug)
      const entryRow = await this.database
        .prepare(`SELECT * FROM ${tableName} WHERE id = ?${activeClause(seed, options?.trashed)} LIMIT 1`)
        .bind(id)
        .first()

      if (!entryRow) {
        throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)
      }

      const data = await this.codec.rowToData(seed, entryRow)
      await this.attachMultiRelations(seed, id, data)
      return data
    } catch (error) {
      if (error instanceof EntryNotFoundError) throw error
      throw this.mapError(error, `findById(${seed.slug}, ${id})`)
    }
  }

  /**
   * Checks whether an entry with `id` exists, without loading or decrypting the row.
   * Trashed rows are invisible unless `options.trashed` says otherwise (same as `findById`).
   * @throws RepositoryError on any database failure.
   */
  async exists(seed: Seed, id: string, options?: { trashed?: TrashedMode }): Promise<boolean> {
    try {
      const tableName = this.getTableName(seed.slug)
      const row = await this.database
        .prepare(`SELECT 1 FROM ${tableName} WHERE id = ?${activeClause(seed, options?.trashed)} LIMIT 1`)
        .bind(id)
        .first()
      return row !== null
    } catch (error) {
      throw this.mapError(error, `exists(${seed.slug}, ${id})`)
    }
  }

  /**
   * Fetches a single entry by its unique `slug`, including its multi-relation arrays.
   * @throws EntryNotFoundError if no row with `slug` exists in the seed's table.
   * @throws RepositoryError on any other database failure.
   */
  async findBySlug(seed: Seed, slug: string): Promise<Record<string, any>> {
    try {
      const tableName = this.getTableName(seed.slug)
      const entryRow = await this.database
        .prepare(`SELECT * FROM ${tableName} WHERE slug = ?${activeClause(seed)} LIMIT 1`)
        .bind(slug)
        .first()

      if (!entryRow) {
        throw new EntryNotFoundError(`Entry with slug "${slug}" not found in ${seed.slug}`)
      }

      const data = await this.codec.rowToData(seed, entryRow)
      await this.attachMultiRelations(seed, entryRow.id as string, data)
      return data
    } catch (error) {
      if (error instanceof EntryNotFoundError) throw error
      throw this.mapError(error, `findBySlug(${seed.slug}, ${slug})`)
    }
  }

  /**
   * Reads the live junction table for a multi-relation branch and returns the distinct parent ids
   * pointing at any of `targetIds`. Draft junction rows are deliberately excluded: the public
   * surface filters published content only.
   */
  async findParentIdsByRelation(
    seed: Seed,
    branchAlias: string,
    targetIds: string[],
    limit: number,
  ): Promise<string[]> {
    if (targetIds.length === 0 || limit <= 0) return []

    const branch = seed.branches.find(b => b.alias === branchAlias)
    if (!branch || !isMultiRelation(branch)) {
      throw new RepositoryError(
        `findParentIdsByRelation: '${branchAlias}' is not a multi-relation branch of ${seed.slug}`,
      )
    }

    const table = junctionTableName(seed.slug, branchAlias)
    const parentTable = this.getTableName(seed.slug)
    // A trashed parent's junction row must not resolve — otherwise a Public API relation
    // subquery would return a trashed parent's id and the caller would fetch it by id.
    const { results } = await this.database
      .prepare(
        `SELECT DISTINCT j.parent_id FROM ${table} j ` +
        `INNER JOIN ${parentTable} p ON p.id = j.parent_id ` +
        `WHERE j.target_id IN ${VALUE_LIST_SQL}` +
        activeClause(seed, 'active', 'p') +
        ` LIMIT ?`,
      )
      .bind(valueListParam(targetIds), limit)
      .all<{ parent_id: string }>()

    return (results ?? []).map(r => r.parent_id)
  }

  /**
   * Computes aggregate facets for a seed: entry counts per `status`, and the distinct set
   * of tag values present across all entries for each `tags`-typed branch (via `json_each`
   * over the JSON-serialized tag column).
   */
  async getFacets(seed: Seed): Promise<{
    statuses: Record<string, number>
    tagsByColumn: Record<string, string[]>
  }> {
    try {
      const tableName = this.getTableName(seed.slug)

      const tagBranches = seed.branches.filter(branch => branch.type === 'tags')
      // An encrypted or hashed column holds no JSON to take elements from: it lists no values.
      const readableBranches = tagBranches.filter(branch => resolveClassification(branch).storage === 'plain')

      const [statusResults, ...tagResults] = await this.database.batch<Record<string, unknown>>([
        this.database
          .prepare(`SELECT status, COUNT(*) as count FROM ${tableName} WHERE 1=1${activeClause(seed)} GROUP BY status`),
        ...readableBranches.map(branch =>
          this.database
            // `json_each` names its column `value`, which a field may be called too.
            .prepare(`SELECT DISTINCT element.value FROM ${tableName}, json_each(${tableName}.${branch.alias}) AS element WHERE element.value IS NOT NULL${activeClause(seed)}`),
        ),
      ])

      const statusesCount: Record<string, number> = {}
      for (const statusRow of statusResults.results || []) {
        statusesCount[statusRow.status as string] = statusRow.count as number
      }

      const tagsByColumn: Record<string, string[]> = {}
      for (const branch of tagBranches) tagsByColumn[branch.alias] = []
      readableBranches.forEach((branch, i) => {
        tagsByColumn[branch.alias] = (tagResults[i].results || []).map(row => row.value as string)
      })

      return { statuses: statusesCount, tagsByColumn }
    } catch (error) {
      throw this.mapError(error, `getFacets(${seed.slug})`)
    }
  }

  /**
   * Checks whether `slug` is already taken in the seed's table.
   * @param excludeId When provided (e.g. during an update), excludes that entry's own row from the check.
   */
  async existsSlug(seed: Seed, slug: string, excludeId?: string): Promise<boolean> {
    try {
      const tableName = this.getTableName(seed.slug)
      let sql = `SELECT 1 FROM ${tableName} WHERE slug = ?${activeClause(seed)}`
      const queryBindings: unknown[] = [slug]

      if (excludeId) {
        sql += ` AND id != ?`
        queryBindings.push(excludeId)
      }

      const entryExistsResult = await this.database.prepare(sql).bind(...queryBindings).first()
      return entryExistsResult !== null
    } catch (error) {
      throw this.mapError(error, `existsSlug(${seed.slug}, ${slug})`)
    }
  }

  async getEntryVersion(seed: Seed, id: string): Promise<number | null> {
    try {
      const row = await this.database
        .prepare(`SELECT updated_at FROM ${this.getTableName(seed.slug)} WHERE id = ?`)
        .bind(id)
        .first<{ updated_at: number }>()
      return row?.updated_at ?? null
    } catch (error) {
      throw this.mapError(error, `getEntryVersion(${seed.slug}, ${id})`)
    }
  }

  /**
   * Distinguishes "no such row" from "row exists but ifMatch was stale" after a zero-change
   * UPDATE, matching the shape `publishDraft`'s claim uses for the same ambiguity.
   * @param trashed Rows that count as existing. An entry in the Trash is "not found" by default.
   */
  async notFoundOrConflict(
    seed: Seed,
    id: string,
    ifMatch?: number,
    trashed: 'active' | 'any' = 'active',
  ): Promise<EntryNotFoundError | EntryConflictError> {
    if (ifMatch !== undefined) {
      const row = await this.database
        .prepare(`SELECT updated_at FROM ${this.getTableName(seed.slug)} WHERE id = ?${activeClause(seed, trashed)}`)
        .bind(id)
        .first<{ updated_at: number }>()
      if (row) {
        return new EntryConflictError({
          seedSlug: seed.slug,
          entryId: id,
          expectedUpdatedAt: ifMatch,
          actualUpdatedAt: row.updated_at,
        })
      }
    }
    return new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)
  }
}
