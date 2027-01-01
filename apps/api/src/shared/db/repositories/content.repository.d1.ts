// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import {
  ContentRepository,
  EntryNotFoundError,
  RepositoryError,
  UnreadableFieldError,
  PrivacyNotConfiguredError,
  SlugConflictError,
  UniqueConflictError,
  RelationTargetNotFoundError,
  DraftConflictError,
  DraftIncompleteError,
  DraftSaveConflictError,
  HookValidationError,
  type SaveDraftOptions,
  type VersionedDraft,
  EntryConflictError,
  type BulkFieldUpdate,
  type BatchWrite,
  type DraftSummary,
  type Seed,
  type Branch,
  type SelectOptions,
  type ParameterizedQuery,
  type PublishDraftOptions,
  type RepositoryOptions,
  type BeechHooks,
  type HookActor,
  type HookContext,
  type IPrivacyService,
  type IQueueService,
  type IDeletionLedger,
  type TrashedMode,
  type PurgeResult,
  EntryReferencedError,
  type PurgeOptions,
  type BulkDeleteResult,
  type IClock,
  buildSelectQuery,
  deserializeFromDb,
  serializeForDb,
  resolveClassification,
  hasBlindIndex,
  isMultiRelation,
  junctionTableName,
  activeClause,
  activeCondition,
  SystemClock,
  UnconfiguredPrivacyService,
  toTrashedSlug,
  fromTrashedSlug,
  VALUE_LIST_SQL,
  valueListParam,
} from '@beechcms/core'
import { BaseD1Repository } from './base.repository.d1'
import { findBlockingPaths, findReferences, heldIdsSql, type BlockingPath } from './purge-references.d1'
import { unionAll } from '../union-all'

// ── Private helpers ───────────────────────────────────────────────────────────

/**
 * A decrypted value in the type its column would have held unencrypted. A ciphertext only holds text,
 * while a number, a date (epoch seconds) and a boolean (0/1) are stored as numbers.
 */
function storedType(branch: Branch, plaintext: string): string | number {
  const isNumeric = branch.type === 'number' || branch.type === 'date' || branch.type === 'boolean'
  return isNumeric && plaintext !== '' && Number.isFinite(Number(plaintext)) ? Number(plaintext) : plaintext
}

/**
 * The blind index a write of `value` would have stored: the hash of its stored serialization
 * (epoch seconds for a date, 0/1 for a boolean), not of the text the filter carries.
 */
function blindIndexOf(branch: Branch, value: unknown, privacyService: IPrivacyService): Promise<string> {
  // A filter may carry a number as text; a stored number never does.
  const isNumericText =
    branch.type === 'number' && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
  const typed = isNumericText ? Number(value) : value
  // A value the field cannot serialize is hashed as written, so it matches nothing rather than everything.
  return privacyService.hash(String(serializeForDb(branch, typed) ?? typed))
}

async function prepareBlindIndexOptions(
  seed: Seed,
  options: SelectOptions,
  privacyService: IPrivacyService
): Promise<SelectOptions> {
  if (!options.filters || options.filters.length === 0) return options

  const newFilters = await Promise.all(
    options.filters.map(async (group) => {
      const branch = seed.branches.find((b) => b.alias === group.column)
      if (!branch) return group

      const resolved = resolveClassification(branch)
      if (resolved.storage !== 'encrypt') return group

      const newConditions = await Promise.all(
        group.conditions.map(async (cond) => {
          const { op, value } = cond
          if (op === 'eq' || op === 'neq') {
            if (value === null || value === undefined) return cond
            return { ...cond, value: await blindIndexOf(branch, value, privacyService) }
          }
          if (op === 'in' || op === 'not_in') {
            if (!Array.isArray(value)) return cond
            const hashedArr = await Promise.all(
              value.map(async (v) => (v === null || v === undefined ? null : await blindIndexOf(branch, v, privacyService)))
            )
            return { ...cond, value: hashedArr as string[] }
          }
          return cond
        })
      )

      return { ...group, conditions: newConditions }
    })
  )

  return { ...options, filters: newFilters }
}


/** Returns the seed's `relation` branches configured for multiple targets (array-valued, stored in junction tables). */
function multiRelBranches(seed: Seed): Branch[] {
  return seed.branches.filter(isMultiRelation)
}

/** Returns the seed's `relation` branches configured for a single target (stored inline as a column). */
function singleRelBranches(seed: Seed): Branch[] {
  return seed.branches.filter(b => b.type === 'relation' && !b.multiple)
}

/** Builds the junction table name for a draft multi-relation branch, e.g. `rel_posts_tags_drafts`. */
function jDraftTable(seedSlug: string, branchAlias: string): string {
  return `${junctionTableName(seedSlug, branchAlias)}_drafts`
}

/** Aliases a draft explicitly wrote, as recorded in its `_touched_fields` column. */
function parseTouchedFields(draftRow: Record<string, unknown>): Set<string> {
  let touchedFields: string[] = []
  if (typeof draftRow['_touched_fields'] === 'string') {
    try {
      touchedFields = JSON.parse(draftRow['_touched_fields'])
    } catch {
      // Unreadable: the draft falls back to its non-null columns.
    }
  }
  return new Set(touchedFields)
}

/**
 * The condition each statement of a version-checked batch carries besides the row write itself. A D1
 * batch does not abort when a statement changes no row, so without it a refused write would still
 * replace relations or move cards. It reads `updated_at`: the write that moves it runs last.
 */
interface WriteGuard {
  sql: string
  bindings: unknown[]
}

/**
 * Moves a row's `updated_at`, the version `ifMatch` compares, strictly forward. Its parameter is the clock's
 * `nowSeconds()`, which counts whole seconds: on its own it can write the value already there, and a writer
 * still holding it would match again.
 */
const BUMP_VERSION_SQL = 'updated_at = MAX(?, updated_at + 1)'

/** The `reason` of a bulk failure nobody can act on, shown as it is; the error itself is only logged. */
const UNEXPECTED_FAILURE = 'Database error'

/** A caller-supplied timestamp (epoch seconds or date string) as epoch seconds, `fallback` when absent. */
function toEpochSeconds(value: unknown, fallback: number): number {
  if (value === undefined || value === null) return fallback
  return typeof value === 'number' ? value : Math.floor(new Date(value as string).getTime() / 1000)
}

/**
 * D1 (Cloudflare SQLite) implementation of {@link ContentRepository}.
 *
 * Persists each seed's entries in a dedicated `content_{slug}` table, with multi-relation
 * branches stored in separate junction tables (`rel_{slug}_{alias}`) rather than as columns,
 * since D1/SQLite has no native array column type. Draft data mirrors this shape in
 * `content_{slug}_drafts` and `rel_{slug}_{alias}_drafts` tables.
 *
 * Lifecycle hooks ({@link BeechHooks}) fire around create/update/delete: `before*` hooks run
 * inside the try block and may transform the payload or abort by throwing; `after*` hooks run
 * once the write has already committed and therefore cannot roll back the mutation.
 */
export class D1ContentRepository extends BaseD1Repository implements ContentRepository {
  private queue?: IQueueService

  constructor(
    database: D1Database,
    private readonly hooks?: BeechHooks,
    private readonly privacyService: IPrivacyService = new UnconfiguredPrivacyService(),
    queue?: IQueueService,
    private readonly deletionLedger?: IDeletionLedger,
    private readonly clock: IClock = SystemClock,
  ) {
    super(database)
    this.queue = queue
  }

  setQueue(queue: IQueueService): void {
    this.queue = queue
  }

  /** Assembles the {@link HookContext} passed to every lifecycle hook invocation. */
  private hookCtx(seed: Seed, actor?: HookActor): HookContext {
    return { seed, repository: this, actor, db: this.database, queue: this.queue }
  }

  /**
   * The stored form of a caller's value. An encrypted field is always encrypted here, whatever the
   * input looks like: a path that moves already stored values copies the columns instead of calling this.
   */
  private async serializeAndProtect(
    branch: Branch,
    value: unknown
  ): Promise<{ value: string | number | null; bidx?: string }> {
    const serialized = serializeForDb(branch, value)
    if (serialized === null || serialized === undefined) {
      return { value: serialized }
    }

    const resolved = resolveClassification(branch)
    if (resolved.storage === 'encrypt') {
      const ciphertext = await this.privacyService.encrypt(String(serialized))
      const bidx = await this.privacyService.hash(String(serialized))
      return { value: ciphertext, bidx }
    }
    if (resolved.storage === 'hash') {
      const hashed = await this.privacyService.hash(String(serialized))
      return { value: hashed }
    }
    return { value: serialized }
  }

  /** Protects every branch present in `data`, in seed order. Multi-relations are left out: they have no column. */
  private protectPresentBranches(
    seed: Seed,
    data: Record<string, unknown>,
  ): Promise<Array<{ branch: Branch; value: string | number | null; bidx?: string }>> {
    return Promise.all(
      seed.branches
        .filter(branch => !isMultiRelation(branch) && Object.hasOwn(data, branch.alias))
        .map(async branch => ({ branch, ...(await this.serializeAndProtect(branch, data[branch.alias])) })),
    )
  }

  /** Decrypts a stored column value when its branch is encrypted, then deserializes it. */
  private async readColumn(branch: Branch, stored: unknown): Promise<unknown> {
    if (
      typeof stored === 'string' &&
      stored !== '' &&
      resolveClassification(branch).storage === 'encrypt'
    ) {
      return deserializeFromDb(branch, storedType(branch, await this.privacyService.decrypt(stored)))
    }
    return deserializeFromDb(branch, stored)
  }

  /** {@link readColumn} for one field of an entry, naming both when its stored value cannot be opened. */
  private async readField(seed: Seed, entryId: string, branch: Branch, stored: unknown): Promise<unknown> {
    try {
      return await this.readColumn(branch, stored)
    } catch (error) {
      // A missing key is a setup fault, not a fault of this value.
      if (error instanceof PrivacyNotConfiguredError) throw error
      throw new UnreadableFieldError(seed.slug, entryId, branch.alias, error)
    }
  }

  /**
   * Deserializes a DB row using the Seed's branch definitions.
   * Skips multi-relation branches — their values come from junction tables.
   *
   * @param options.tolerateUnreadable A column that cannot be decrypted reads as null instead of
   *   failing the row. Only for deletions: removing an entry must not depend on reading it.
   */
  private async rowToData(
    seed: Seed,
    row: Record<string, any>,
    options?: { tolerateUnreadable?: boolean },
  ): Promise<Record<string, any>> {
    const data: Record<string, any> = {
      id: row.id,
      slug: row.slug,
      status: row.status,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }

    // Active-path rows always carry deleted_at NULL, so this stays invisible to every
    // public/active payload; only a row read via trashed: 'trashed' | 'all' gets the key.
    if (row.deleted_at != null) {
      data.deleted_at = row.deleted_at
    }

    const branchEntries = await Promise.all(
      seed.branches.map(async (branch) => {
        if (isMultiRelation(branch) || !Object.hasOwn(row, branch.alias)) return null
        const read = this.readField(seed, row.id, branch, row[branch.alias])
        if (!options?.tolerateUnreadable) return { alias: branch.alias, val: await read }
        return {
          alias: branch.alias,
          val: await read.catch(() => {
            console.warn(`Unreadable column ${seed.slug}.${branch.alias} on entry ${row.id}`)
            return null
          }),
        }
      })
    )

    for (const entry of branchEntries) {
      if (entry) {
        data[entry.alias] = entry.val
      }
    }

    if (row.position !== undefined) data.position = row.position

    return data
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
      const processedOptions = await prepareBlindIndexOptions(seed, options, this.privacyService)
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

      const contentEntries = await Promise.all((batchResults.results || []).map(row => this.rowToData(seed, row as Record<string, unknown>)))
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

      const data = await this.rowToData(seed, entryRow)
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

      const data = await this.rowToData(seed, entryRow)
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

    for (const { branch, value, bidx } of await this.protectPresentBranches(seed, data)) {
      columnNames.push(branch.alias)
      placeholders.push('?')
      queryBindings.push(value)

      if (hasBlindIndex(branch)) {
        columnNames.push(`${branch.alias}_bidx`)
        placeholders.push('?')
        queryBindings.push(bidx ?? null)
      }
    }

    const nowEpoch = this.clock.nowSeconds()
    columnNames.push('created_at', 'updated_at')
    placeholders.push('?', '?')
    queryBindings.push(toEpochSeconds(data.created_at, nowEpoch), toEpochSeconds(data.updated_at, nowEpoch))

    const mainSql = `INSERT INTO ${tableName} (${columnNames.join(', ')}) VALUES (${placeholders.join(', ')})`
    return this.database.prepare(mainSql).bind(...queryBindings)
  }

  /** The statements that create an entry: its main row first, then its junction rows. */
  private async buildCreateStmts(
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
  private async buildUpdateMainStmt(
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

    for (const { branch, value, bidx } of await this.protectPresentBranches(seed, data)) {
      updateClauses.push(`${branch.alias} = ?`)
      queryBindings.push(value)

      // A cleared value has no index: leaving the old one would keep matching, and reserving, it.
      if (hasBlindIndex(branch)) {
        updateClauses.push(`${branch.alias}_bidx = ?`)
        queryBindings.push(bidx ?? null)
      }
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

  /**
   * Distinguishes "no such row" from "row exists but ifMatch was stale" after a zero-change
   * UPDATE, matching the shape `publishDraft`'s claim uses for the same ambiguity.
   * @param trashed Rows that count as existing. An entry in the Trash is "not found" by default.
   */
  private async notFoundOrConflict(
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
  private buildJunctionReplacements(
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
  private buildDraftJunctionReplacement(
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
  private liveGuard(seed: Seed, id: string, updatedAt?: number): WriteGuard {
    const isVersioned = updatedAt !== undefined
    return {
      sql: `EXISTS (SELECT 1 FROM ${this.getTableName(seed.slug)} WHERE id = ?${activeClause(seed)}${isVersioned ? ' AND updated_at = ?' : ''})`,
      bindings: isVersioned ? [id, updatedAt] : [id],
    }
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
  private getBulkArrayUpdateStmts(seed: Seed, tableName: string, id: string, alias: string, update: BulkFieldUpdate): D1PreparedStatement[] {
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
   * Applies a bulk field update to a single entry as one batch: a main-table `UPDATE` for
   * `set`-kind fields plus any junction statements for array-kind fields.
   * @throws EntryNotFoundError if the main `UPDATE` affects zero rows (id doesn't exist or is in the Trash).
   */
  private async processBulkUpdateSingle(
    seed: Seed,
    id: string,
    fields: Record<string, BulkFieldUpdate>,
    tableName: string
  ): Promise<void> {
    const stmts: D1PreparedStatement[] = []

    const setClauses: string[] = [BUMP_VERSION_SQL]
    const setBindings: unknown[] = [this.clock.nowSeconds()]

    for (const [alias, update] of Object.entries(fields)) {
      if (update.kind === 'set') {
        const branch = seed.branches.find(b => b.alias === alias)
        const protectedResult = branch ? await this.serializeAndProtect(branch, update.value) : { value: update.value as string }
        setClauses.push(`${alias} = ?`)
        setBindings.push(protectedResult.value)
        if (branch && hasBlindIndex(branch)) {
          setClauses.push(`${alias}_bidx = ?`)
          setBindings.push(protectedResult.bidx ?? null)
        }
      } else {
        stmts.push(...this.getBulkArrayUpdateStmts(seed, tableName, id, alias, update))
      }
    }

    stmts.unshift(
      this.database
        // A bulk edit must never resurrect or mutate a trashed row.
        .prepare(`UPDATE ${tableName} SET ${setClauses.join(', ')} WHERE id = ?${activeClause(seed)}`)
        .bind(...setBindings, id),
    )

    const results = await this.database.batch(stmts)
    if ((results[0].meta?.changes ?? 0) === 0) {
      throw new EntryNotFoundError(`Entry ${id} not found in ${seed.slug}`)
    }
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

    if (this.hooks?.beforeCreate) {
      const result = await this.hooks.beforeCreate(payload, this.hookCtx(seed, options?.actor))
      if (result) payload = result
    }

    try {
      if (await this.existsSlug(seed, slug)) {
        throw new SlugConflictError(`Slug "${slug}" already exists for ${seed.slug}`)
      }

      const batchStmts = await this.buildCreateStmts(seed, id, slug, status, payload)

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
    if (this.hooks?.afterCreate) {
      const entry = { id, slug, status, ...payload }
      await this.hooks.afterCreate(entry, this.hookCtx(seed, options?.actor))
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

    if (this.hooks?.beforeUpdate) {
      const result = await this.hooks.beforeUpdate(id, payload, this.hookCtx(seed, options?.actor))
      if (result) payload = result
    }

    try {
      // Best effort: without the stored row every field is written, and a missing entry surfaces below.
      const existing = await this.findById(seed, id).catch(() => null)

      let payloadToUpdate = payload
      if (existing) {
        payloadToUpdate = {}
        for (const [key, val] of Object.entries(payload)) {
          if (Object.hasOwn(existing, key)) {
            if (JSON.stringify(val) === JSON.stringify(existing[key])) continue
          }
          payloadToUpdate[key] = val
        }
      }

      const { stmt, junctionUpdates } = await this.buildUpdateMainStmt(seed, id, payloadToUpdate, status, options?.ifMatch)

      if (!stmt && junctionUpdates.length === 0) return

      // Past the early return there is always a main statement: a relation change also stamps `updated_at`.
      const mainStmt = stmt!
      const guard = this.liveGuard(seed, id, options?.ifMatch)
      const junctionStmts = this.buildJunctionReplacements(seed.slug, id, junctionUpdates, payload, guard)

      if (junctionStmts.length === 0) {
        const updateResult = await mainStmt.run()
        if (updateResult.meta.changes === 0) {
          throw await this.notFoundOrConflict(seed, id, options?.ifMatch)
        }
      } else {
        // The entry goes last: it moves the version the relation statements check.
        const results = await this.database.batch([...junctionStmts, mainStmt])
        const mainResult = results[results.length - 1]
        if ((mainResult.meta?.changes ?? 0) === 0) {
          throw await this.notFoundOrConflict(seed, id, options?.ifMatch)
        }
      }
    } catch (error) {
      if (error instanceof EntryNotFoundError || error instanceof EntryConflictError) throw error
      throw this.mapError(error, `update(${seed.slug}, ${id})`)
    }

    // afterUpdate gira DOPO il commit del batch: NON puo fare rollback.
    if (this.hooks?.afterUpdate) {
      const entry = { id, ...payload, ...(status ? { status } : {}) }
      await this.hooks.afterUpdate(entry, this.hookCtx(seed, options?.actor))
    }
  }

  /**
   * Reversible delete: stamps `deleted_at` from the clock, renames the slug with `toTrashedSlug`
   * and returns the row as it was. Runs `beforeDelete`/`afterDelete`.
   */
  async softDelete(seed: Seed, id: string, options?: RepositoryOptions): Promise<{ row: Record<string, any> }> {
    if (this.hooks?.beforeDelete) {
      await this.hooks.beforeDelete(id, this.hookCtx(seed, options?.actor))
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

      row = await this.rowToData(seed, entryRow, { tolerateUnreadable: true })
    } catch (error) {
      if (error instanceof EntryNotFoundError) throw error
      throw this.mapError(error, `softDelete(${seed.slug}, ${id})`)
    }

    // afterDelete runs after the commit: it cannot roll the write back.
    if (this.hooks?.afterDelete) {
      await this.hooks.afterDelete(id, this.hookCtx(seed, options?.actor))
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
    return { row: await this.rowToData(seed, entryRow) }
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
    if (this.hooks?.beforeDelete) {
      await this.hooks.beforeDelete(id, this.hookCtx(seed, options?.actor))
    }

    const tableName = this.getTableName(seed.slug)
    // Trashed-only by default; 'any' lets reconciliation re-erase a row a DB restore made live.
    const purgeable = `id = ?${activeClause(seed, options?.trashed ?? 'trashed')}`

    let row: Record<string, any>
    try {
      const entryRow = await this.database
        .prepare(`SELECT * FROM ${tableName} WHERE ${purgeable}`)
        .bind(id)
        .first()

      if (!entryRow) {
        // Restoring an entry moves its version: a caller that read it in the Trash gets a conflict, not a 404.
        const ifMatch = options?.ifMatch
        const moved = ifMatch !== undefined && (await this.getEntryVersion(seed, id)) !== ifMatch
        throw await this.notFoundOrConflict(seed, id, moved ? ifMatch : undefined)
      }
      // Checked before the ledger only: once the erasure is recorded the delete must follow, or reconciliation
      // would later erase an entry that was kept.
      if (options?.ifMatch !== undefined && entryRow.updated_at !== options.ifMatch) {
        throw await this.notFoundOrConflict(seed, id, options.ifMatch, 'any')
      }

      row = await this.rowToData(seed, entryRow, { tolerateUnreadable: true })
    } catch (error) {
      if (error instanceof EntryNotFoundError || error instanceof EntryConflictError) throw error
      throw this.mapError(error, `purge(${seed.slug}, ${id})`)
    }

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
      const isVersioned = options?.ifMatch !== undefined
      const deleted = await this.database
        .prepare(`DELETE FROM ${tableName} WHERE ${purgeable}${isVersioned ? ' AND updated_at = ?' : ''}`)
        .bind(id, ...(isVersioned ? [options.ifMatch] : []))
        .run()
      erased = deleted.meta.changes > 0
    } catch (error) {
      throw this.mapError(error, `purge(${seed.slug}, ${id})`)
    }

    if (!erased) {
      // A row still there was restored meanwhile. One that is gone was erased by another purge, whose event stays.
      if (this.deletionLedger && (await this.exists(seed, id, { trashed: 'any' }))) {
        await this.deletionLedger.withdraw(seed.slug, id)
      }
      throw await this.notFoundOrConflict(seed, id, options?.ifMatch, 'any')
    }

    if (this.hooks?.afterDelete) {
      await this.hooks.afterDelete(id, this.hookCtx(seed, options?.actor))
    }

    return { row, ledgerWritten }
  }

  /**
   * What a bulk operation reports for an id it could not write. The text of a database error names tables and
   * columns, so it goes to the log only; the errors kept as they are were written for the caller.
   */
  private bulkFailureReason(error: unknown, context: string): string {
    if (error instanceof EntryNotFoundError) return 'not-found'
    if (error instanceof UniqueConflictError) return `unique-conflict:${error.field}`
    if (
      error instanceof HookValidationError ||
      error instanceof EntryReferencedError ||
      error instanceof UnreadableFieldError
    ) {
      return error.message
    }
    console.error(`${context} failed:`, error)
    return UNEXPECTED_FAILURE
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
        failed.push({ id, reason: this.bulkFailureReason(error, `bulkRestore(${seed.slug}, ${id})`) })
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
          reason: this.bulkFailureReason(error, `bulkPurge(${seed.slug}, ${id})`),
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

  /** Conditional `UPDATE` that adds a signed delta to a numeric field, bounded by `min`/`max` on the new value. */
  private buildMutateFieldStmt(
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
      const result = await this.buildMutateFieldStmt(seed, id, fieldName, operation, options, 'mutateField').run()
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
          stmts.push(...await this.buildCreateStmts(op.seed, op.id, op.slug, op.status, op.data))
        } else if (op.kind === 'update') {
          const { stmt, junctionUpdates } = await this.buildUpdateMainStmt(op.seed, op.id, op.data, op.status)
          if (stmt) stmts.push(stmt)
          stmts.push(...this.buildJunctionReplacements(op.seed.slug, op.id, junctionUpdates, op.data, this.liveGuard(op.seed, op.id)))
        } else if (op.kind === 'mutateField') {
          stmts.push(this.buildMutateFieldStmt(op.seed, op.id, op.fieldName, op.operation, op.options, 'runBatch'))
        }
      }

      if (stmts.length === 1) await stmts[0].run()
      else if (stmts.length > 1) await this.database.batch(stmts)
    } catch (error) {
      if (error instanceof RepositoryError) throw error
      throw this.mapError(error, 'runBatch')
    }
  }

  /** The error of a `saveDraft` whose condition did not hold, with the version the draft has now. */
  private async draftSaveConflict(seed: Seed, entryId: string, expected: number | null): Promise<DraftSaveConflictError> {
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

      for (const { branch, value, bidx } of await this.protectPresentBranches(seed, data)) {
        columnNames.push(branch.alias)
        placeholders.push('?')
        queryBindings.push(value)
        updateClauses.push(`${branch.alias} = EXCLUDED.${branch.alias}`)

        if (hasBlindIndex(branch)) {
          columnNames.push(`${branch.alias}_bidx`)
          placeholders.push('?')
          queryBindings.push(bidx ?? null)
          updateClauses.push(`${branch.alias}_bidx = EXCLUDED.${branch.alias}_bidx`)
        }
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
        let guard: WriteGuard | undefined
        if (onlyIfAbsent) {
          guard = { sql: `NOT EXISTS (SELECT 1 FROM ${draftTableName} WHERE entry_id = ?)`, bindings: [entryId] }
        } else if (ifMatch !== undefined) {
          guard = { sql: `EXISTS (SELECT 1 FROM ${draftTableName} WHERE entry_id = ? AND updated_at = ?)`, bindings: [entryId, ifMatch] }
        }
        const junctionStmts = junctionUpdates.flatMap(branch =>
          this.buildDraftJunctionReplacement(seed.slug, entryId, branch.alias, (data[branch.alias] ?? []) as string[], guard),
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

  async getPublishVersion(seed: Seed, entryId: string): Promise<number | null> {
    if (!seed.allowDrafts) return this.getEntryVersion(seed, entryId)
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
  private async draftRowToData(seed: Seed, entryId: string, draftRow: Record<string, any>): Promise<Record<string, any>> {
    const mRelBranches = multiRelBranches(seed)
    const touchedSet = parseTouchedFields(draftRow)

    const draftData: Record<string, any> = {}

    const draftEntries = await Promise.all(
      seed.branches.map(async (branch) => {
        if (isMultiRelation(branch)) return null

        const stored = draftRow[branch.alias]
        if (stored === null) return touchedSet.has(branch.alias) ? { alias: branch.alias, val: null } : null
        return { alias: branch.alias, val: await this.readField(seed, entryId, branch, stored) }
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
    try {
      if (!seed.allowDrafts) return

      const draftTableName = this.getTableName(seed.slug, true)
      const liveTableName = this.getTableName(seed.slug)

      const draftRow = await this.database
        .prepare(`SELECT * FROM ${draftTableName} WHERE entry_id = ?`)
        .bind(entryId)
        .first<Record<string, any>>()

      if (!draftRow) {
        const liveRow = await this.database
          .prepare(`SELECT updated_at FROM ${liveTableName} WHERE id = ? AND status = 'draft'${activeClause(seed)}`)
          .bind(entryId)
          .first<{ updated_at: number }>()

        if (!liveRow) {
          throw new EntryNotFoundError(`No draft found for ${entryId} in ${seed.slug}`)
        }
        const liveVersion = liveRow.updated_at
        if (options?.ifMatch !== undefined && options.ifMatch !== liveVersion) {
          throw await this.notFoundOrConflict(seed, entryId, options.ifMatch)
        }

        await options?.check?.(null)
        // Same version and still no draft: what the check approved is what goes live.
        const published = await this.database
          .prepare(`UPDATE ${liveTableName} SET status = 'published', ${BUMP_VERSION_SQL}
            WHERE id = ?${activeClause(seed)} AND updated_at = ? AND NOT EXISTS (SELECT 1 FROM ${draftTableName} WHERE entry_id = ?)`)
          .bind(this.clock.nowSeconds(), entryId, liveVersion, entryId)
          .run()
        if ((published.meta?.changes ?? 0) === 0) {
          const conflict = await this.draftSaveConflict(seed, entryId, null)
          throw conflict.actualUpdatedAt === null ? await this.notFoundOrConflict(seed, entryId, liveVersion) : conflict
        }
        return
      }

      const draftVersion = draftRow['updated_at'] as number
      if (options?.ifMatch !== undefined && options.ifMatch !== draftVersion) {
        throw await this.draftSaveConflict(seed, entryId, options.ifMatch)
      }

      // The row read above is the one written below, so what the check approves is what goes live.
      if (options?.check) await options.check(await this.draftRowToData(seed, entryId, draftRow))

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

      const updateClauses: string[] = []
      const queryBindings: unknown[] = []

      for (const branch of seed.branches) {
        if (isMultiRelation(branch)) continue
        if (touchedSet.has(branch.alias) || draftRow[branch.alias] !== null) {
          updateClauses.push(`${branch.alias} = ?`)
          queryBindings.push(draftRow[branch.alias])
          // The draft already holds the stored form, so the columns are copied as they are:
          // the value and its blind index together.
          if (hasBlindIndex(branch)) {
            updateClauses.push(`${branch.alias}_bidx = ?`)
            queryBindings.push(draftRow[`${branch.alias}_bidx`] ?? null)
          }
        }
      }

      updateClauses.push("status = 'published'", BUMP_VERSION_SQL)
      const updateSql = `UPDATE ${liveTableName} SET ${updateClauses.join(', ')} WHERE id = ? AND ${guard.sql}`
      queryBindings.push(this.clock.nowSeconds(), entryId, ...guard.bindings)

      const batchStmts: D1PreparedStatement[] = [claim]

      for (const branch of mRelBranches) {
        if (touchedSet.has(branch.alias)) {
          const targets = { [branch.alias]: mRelDraftIds.get(branch.alias) ?? [] }
          batchStmts.push(...this.buildJunctionReplacements(seed.slug, entryId, [branch], targets, guard))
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
        const live = await this.database
          .prepare(`SELECT updated_at FROM ${liveTableName} WHERE id = ?${activeClause(seed)}`)
          .bind(entryId)
          .first<{ updated_at: number }>()

        if (!live) {
          throw new EntryNotFoundError(`No live entry ${entryId} in ${seed.slug}`)
        }
        if (snapshotAt === null || live.updated_at === snapshotAt) {
          throw await this.draftSaveConflict(seed, entryId, draftVersion)
        }
        throw new DraftConflictError({
          seedSlug: seed.slug,
          entryId,
          snapshotAt,
          liveUpdatedAt: live.updated_at,
        })
      }
    } catch (error) {
      if (error instanceof DraftConflictError) throw error
      if (error instanceof DraftSaveConflictError || error instanceof EntryConflictError) throw error
      if (error instanceof DraftIncompleteError) throw error
      if (error instanceof EntryNotFoundError) throw error
      if (error instanceof RelationTargetNotFoundError) throw error
      throw this.mapError(error, `publishDraft(${seed.slug}, ${entryId})`)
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
    const tableName = this.getTableName(seed.slug)
    let updated = 0
    const failed: Array<{ id: string; reason: string }> = []

    for (const id of ids) {
      try {
        await this.processBulkUpdateSingle(seed, id, fields, tableName)
        updated++
      } catch (err) {
        const context = `bulkUpdate(${seed.slug}, ${id})`
        const isMissingTarget = err instanceof Error && /FOREIGN KEY constraint failed/i.test(err.message)
        const error = err instanceof EntryNotFoundError ? err : this.mapError(err, context)
        failed.push({ id, reason: isMissingTarget ? `relation-target-not-found:${id}` : this.bulkFailureReason(error, context) })
      }
    }

    return { updated, failed }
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

  /**
   * Updates an entry's field values (optional) and its kanban board position atomically in one
   * batch: an optional main-row/junction update via {@link buildUpdateMainStmt}, plus an upsert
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
      const update = patch ? await this.buildUpdateMainStmt(seed, id, patch, undefined, ctx.ifMatch) : null
      const mainStmt = update?.stmt ?? null
      // Without an entry write there is no version to check: the move only reorders the card.
      const guard = mainStmt ? this.liveGuard(seed, id, ctx.ifMatch) : undefined

      const relatedStmts = [
        ...(update ? this.buildJunctionReplacements(seed.slug, id, update.junctionUpdates, patch!, guard) : []),
        this.database.prepare(`
          INSERT INTO kanban_positions (seed_slug, entry_id, axis_branch_id, position, updated_at)
          ${guard ? `SELECT ?, ?, ?, ?, ? WHERE ${guard.sql}` : 'VALUES (?, ?, ?, ?, ?)'}
          ON CONFLICT(seed_slug, entry_id, axis_branch_id)
            DO UPDATE SET position = excluded.position, updated_at = excluded.updated_at
        `).bind(seed.slug, id, axisBranchId, position, this.clock.nowSeconds(), ...(guard?.bindings ?? [])),
      ]

      if (!mainStmt) {
        await this.database.batch(relatedStmts)
      } else {
        const results = await this.database.batch([...relatedStmts, mainStmt])
        const mainResult = results[results.length - 1]
        if ((mainResult.meta?.changes ?? 0) === 0) {
          throw await this.notFoundOrConflict(seed, id, ctx.ifMatch)
        }
      }

      return { success: true }
    } catch (error) {
      if (error instanceof EntryNotFoundError || error instanceof EntryConflictError) throw error
      throw this.mapError(error, `updateWithKanbanPosition(${seed.slug}, ${id})`)
    }
  }
}
