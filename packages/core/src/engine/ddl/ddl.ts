// SPDX-License-Identifier: MIT
import type {
  Seed,
  Branch,
  BranchType,
  FilterGroup,
  FilterType,
  FilterCondition,
  SelectOptions,
  ParameterizedQuery,
} from '../types.js';
import { resolvePolicies, resolveClassification } from '../privacy/policies.js'
import { SEED_SLUG_RE } from '../seeds/seed-slug.js'
import { effectiveDeleteRule } from '../relations/delete-rule.js'
import type { PhysicalIndex, SeedPhysicalState } from './physical-state.js'
import { retypeExpression } from './retype-conversion.js'


/**
 * Helper function to determine if a branch requires a blind index column.
 * Returns true if storage classification is 'encrypt' and filtering is not explicitly disabled.
 */
export function hasBlindIndex(branch: Branch): boolean {
  const resolved = resolveClassification(branch)
  return resolved.storage === 'encrypt' && branch.policies?.filter !== false
}


/**
 * The encrypted field whose blind index column is called `column`, if any. SQLite ignores the case of a name,
 * so `Email_bidx` is the same column as `email_bidx`.
 */
export function blindIndexOwner(seed: Pick<Seed, 'branches'>, column: string): Branch | undefined {
  const name = column.toLowerCase()
  return seed.branches.find(b => !isMultiRelation(b) && hasBlindIndex(b) && `${b.alias}_bidx`.toLowerCase() === name)
}


/** Whether the branch is a many-to-many relation: stored in a junction table, with no column of its own. */
export function isMultiRelation(branch: Branch): boolean {
  return branch.type === 'relation' && branch.multiple === true
}


/**
 * SQL type mapping definition for branch types.
 */
interface BranchSqlDef {
  /** SQLite column type used to store this branch type. */
  sqlType: 'TEXT' | 'REAL' | 'INTEGER'
}


/**
 * Mapping of core branch types to SQLite column types.
 */
const BRANCH_TYPE_SQL: Record<BranchType, BranchSqlDef> = {
  text:     { sqlType: 'TEXT'    },
  number:   { sqlType: 'REAL'    },
  boolean:  { sqlType: 'INTEGER' },
  date:     { sqlType: 'INTEGER' },  // Unix timestamp (seconds)
  json:     { sqlType: 'TEXT'    },  // Serialized JSON string
  richtext: { sqlType: 'TEXT'    },
  file:     { sqlType: 'TEXT'    },  // Single URL or serialized JSON array of URLs
  tags:     { sqlType: 'TEXT'    },  // Serialized JSON array or object
  relation: { sqlType: 'TEXT'    },  // Foreign Key reference stored as TEXT (id of the target row)
  repeater: { sqlType: 'TEXT'    },  // Serialized JSON array of records
  group:    { sqlType: 'TEXT'    },  // Serialized JSON object of named sub-fields
}


/** The only referential actions a relation may declare. */
export const ON_DELETE_RULES: ReadonlySet<string> = new Set<NonNullable<Branch['onDelete']>>(['CASCADE', 'SET NULL', 'RESTRICT'])


/** Whether `type` is a branch type the engine knows how to store. */
export function isBranchType(type: unknown): type is BranchType {
  return typeof type === 'string' && Object.hasOwn(BRANCH_TYPE_SQL, type)
}


// DDL cannot bind parameters: the type, the target and the delete rule are written into the statement as they are.
// The generators check them again, so a definition that never went through seed validation cannot reach SQL.
function sqlTypeOf(branch: Branch): BranchSqlDef['sqlType'] {
  if (!isBranchType(branch.type)) throw new Error(`Branch "${branch.alias}" has an unknown type`)
  return BRANCH_TYPE_SQL[branch.type].sqlType
}


/** `REFERENCES content_{target}(id) ON DELETE …` for a relation branch. */
function referenceClause(branch: Branch): string {
  if (!branch.targetSeed) {
    throw new Error(`Branch "${branch.alias}" is of type 'relation' but has no targetSeed`)
  }
  if (!SEED_SLUG_RE.test(branch.targetSeed)) {
    throw new Error(`Branch "${branch.alias}" has an invalid targetSeed`)
  }
  const rule = effectiveDeleteRule(branch)
  if (!ON_DELETE_RULES.has(rule)) {
    throw new Error(`Branch "${branch.alias}" has an unknown onDelete rule`)
  }
  return `REFERENCES content_${branch.targetSeed}(id) ON DELETE ${rule}`
}


/**
 * System-defined columns that exist on all content tables.
 */
export const SYSTEM_COLUMNS = new Set(['id', 'slug', 'status', 'created_at', 'updated_at', 'deleted_at'])


/** System columns with a plain index. `slug` has a unique one. */
const INDEXED_SYSTEM_COLUMNS = ['status', 'created_at', 'deleted_at'] as const


/**
 * Returns the SQL table name for a given Seed.
 * 
 * @param seed The seed definition.
 * @returns The table name.
 */
export function tableName(seed: Seed): string {
  return `content_${seed.slug}`
}


/**
 * Returns the draft SQL table name for a given Seed.
 * 
 * @param seed The seed definition.
 * @returns The draft table name.
 */
export function draftTableName(seed: Seed): string {
  return `content_${seed.slug}_drafts`
}


/**
 * Returns the FTS (Full-Text Search) virtual table name for a given Seed.
 * 
 * @param seed The seed definition.
 * @returns The FTS table name.
 */
export function ftsTableName(seed: Pick<Seed, 'slug'>): string {
  return `fts_${seed.slug}`
}


/**
 * Returns the vector table name for a given Seed.
 * 
 * @param seed The seed definition.
 * @returns The vector table name.
 */
export function vectorTableName(seed: Seed): string {
  return `vector_${seed.slug}`
}


/**
 * Determines whether a column is valid for a given Seed (either system column or branch alias).
 * 
 * @param seed The seed definition.
 * @param col The column name to check.
 * @returns True if the column is valid, false otherwise.
 */
export function isValidColumn(seed: Seed, col: string): boolean {
  if (SYSTEM_COLUMNS.has(col)) return true
  return seed.branches.some(b => b.alias === col)
}


/**
 * Filters the branches of a Seed to return only the ones that are indexable for full-text search.
 * 
 * @param seed The seed definition.
 * @returns An array of indexable branches.
 */
export function indexableSearchBranches(seed: Pick<Seed, 'branches'>): Branch[] {
  return seed.branches.filter(b => {
    if (b.type !== 'text' && b.type !== 'richtext') return false
    // The column of a sealed field holds ciphertext or a hash: there is no text in it to match.
    const { search, public: isPublic, privacy } = resolvePolicies(b)
    return search && isPublic && privacy === 'plain'
  })
}


/**
 * Builds the SQL foreign key clause for a single-value relation branch.
 * 
 * Multi-relation branches (multiple: true) produce NO column on the parent table;
 * they live in a dedicated junction table. Returns an empty string for them.
 *
 * @param branch The branch definition.
 * @throws {Error} If the relation branch is missing the `targetSeed` parameter.
 * @returns The foreign key SQL clause, or an empty string.
 */
function buildForeignKeyClause(branch: Branch): string {
  if (branch.type !== 'relation' || isMultiRelation(branch)) return ''
  return ` ${referenceClause(branch)}`
}


/** Type and foreign key of a branch column, the same whether the table is created, extended or retyped. */
function columnDefinition(branch: Branch): string {
  return `${sqlTypeOf(branch)}${buildForeignKeyClause(branch)}`
}


/**
 * Generates the SQL `CREATE TABLE IF NOT EXISTS content_{slug}` statement
 * with system columns and one column per branch. A column takes any value: what a field
 * requires is enforced by `generateWriteRules`.
 * 
 * @param seed The seed definition.
 * @returns The CREATE TABLE SQL statement.
 */
export function generateCreateTable(seed: Seed): string {
  const table = tableName(seed)
  const lines: string[] = [
    `CREATE TABLE IF NOT EXISTS ${table} (`,
    `  id         TEXT    NOT NULL PRIMARY KEY,`,
    // Uniqueness lives in a PARTIAL unique index instead, so a trashed row stops reserving
    // its slug. An inline UNIQUE would become a sqlite_autoindex that no ALTER TABLE can drop later.
    `  slug       TEXT    NOT NULL,`,
    `  status     TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'published', 'archived')),`,
  ]

  for (const branch of seed.branches) {
    if (isMultiRelation(branch)) continue
    lines.push(`  ${branch.alias}  ${columnDefinition(branch)},`)
    if (hasBlindIndex(branch)) {
      lines.push(`  ${branch.alias}_bidx  TEXT,`)
    }
  }

  lines.push(`  created_at INTEGER NOT NULL DEFAULT (unixepoch()),`)
  lines.push(`  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),`)
  lines.push(`  deleted_at INTEGER`)
  lines.push(`);`)

  return lines.join('\n')
}


/** The columns a draft table holds for the branches: no foreign key, the target may be gone before the draft is published. */
function draftBranchColumns(seed: Seed): { name: string; definition: string }[] {
  return seed.branches.flatMap(branch => {
    if (isMultiRelation(branch)) return []
    const column = { name: branch.alias, definition: sqlTypeOf(branch) }
    return hasBlindIndex(branch) ? [column, { name: `${branch.alias}_bidx`, definition: 'TEXT' }] : [column]
  })
}


/**
 * `ADD COLUMN` statements for the branch columns an existing draft table does not have yet.
 *
 * @param seed The seed definition. Caller must have verified `seed.allowDrafts`.
 * @param columns The columns content_{slug}_drafts has now.
 * @returns The ALTER TABLE statements.
 */
export function generateAddDraftColumns(seed: Seed, columns: ReadonlySet<string>): string[] {
  return draftBranchColumns(seed)
    .filter(column => !columns.has(column.name))
    .map(column => `ALTER TABLE ${draftTableName(seed)} ADD COLUMN ${column.name} ${column.definition};`)
}


/**
 * Generates the SQL `CREATE TABLE IF NOT EXISTS content_{slug}_drafts` statement
 * for seeds that allow drafts.
 * 
 * @param seed The seed definition.
 * @returns The draft table CREATE TABLE SQL statement, or null if drafts are disabled.
 */
export function generateDraftTable(seed: Seed): string | null {
  if (!seed.allowDrafts) return null

  const table = `content_${seed.slug}_drafts`
  const mainTable = `content_${seed.slug}`
  const lines: string[] = [
    `CREATE TABLE IF NOT EXISTS ${table} (`,
    `  entry_id  TEXT NOT NULL PRIMARY KEY`,
    `            REFERENCES ${mainTable}(id) ON DELETE CASCADE,`,
  ]

  for (const column of draftBranchColumns(seed)) {
    lines.push(`  ${column.name}  ${column.definition},`)
  }

  lines.push(`  _touched_fields  TEXT,`)
  // Live-row `updated_at` as it stood when this draft was created, written once and never re-based.
  // Nullable on purpose: drafts created before optimistic-concurrency publish existed carry NULL and
  // publish unchecked, so enabling this feature cannot block an in-flight draft.
  lines.push(`  live_snapshot_at  INTEGER,`)
  lines.push(`  updated_at  INTEGER NOT NULL DEFAULT (unixepoch())`)
  lines.push(`);`)

  return lines.join('\n')
}


/**
 * Generates the SQL `ALTER TABLE content_{slug} ADD COLUMN {alias} {type}` statement.
 *
 * @param seed The seed definition.
 * @param branch The branch definition for the new column.
 * @returns The ALTER TABLE SQL statement.
 */
export function generateAddColumn(seed: Seed, branch: Branch): string {
  return `ALTER TABLE ${tableName(seed)} ADD COLUMN ${branch.alias} ${columnDefinition(branch)};`
}

/**
 * Generates the `ALTER TABLE content_{slug}_drafts ADD COLUMN live_snapshot_at INTEGER` statement
 * for a draft table provisioned before the column existed.
 *
 * System column, not a branch — `generateAddColumn` iterates `seed.branches` and can never emit it.
 * NOT idempotent: `ADD COLUMN` fails when the column is already present and `ISchemaMutator.execDdl`
 * aborts the whole batch on the first failing statement, so the caller MUST check the physical
 * columns first (see `planExtendSeed`).
 *
 * @param seed The seed definition. Caller must have verified `seed.allowDrafts`.
 * @returns The ALTER TABLE statement.
 */
export function generateAddDraftSnapshotColumn(seed: Seed): string {
  return `ALTER TABLE content_${seed.slug}_drafts ADD COLUMN live_snapshot_at INTEGER;`
}


/**
 * Name of the index on one column of the content table. `:` cannot occur in a slug or an alias, so no two
 * columns of any two seeds share a name: with `_`, `IF NOT EXISTS` could silently skip an index.
 */
export function columnIndexName(slug: string, column: string): string {
  return `idx_${slug}:${column}`
}

/** Name of the index that keeps the slugs of active entries unique. `slug` is a system column, so no field has it. */
export function slugIndexName(slug: string): string {
  return `uq_${slug}:slug`
}

function junctionIndexName(junction: string, side: 'parent' | 'target'): string {
  return `idx_${junction}:${side}`
}

/** Whether the branch column holds ciphertext looked up by blind index. A relation keeps its value index: joins need it. */
function storesCiphertext(branch: Branch): boolean {
  return branch.type !== 'relation' && hasBlindIndex(branch)
}

/**
 * Lists the indexes a branch column carries, as name/column pairs: the blind index for an encrypted branch,
 * the value index for any other. Ciphertext uses a random IV, so an index on it could never match a lookup.
 * Single source for both index creation and column teardown.
 */
function branchIndexes(seed: Seed, branch: Branch): { name: string; column: string }[] {
  if (isMultiRelation(branch)) return []
  const isRelation = branch.type === 'relation'
  if (!isRelation && !resolvePolicies(branch).filter) return []
  const indexes: { name: string; column: string }[] = []
  if (['text', 'number', 'date', 'boolean', 'relation'].includes(branch.type) && !storesCiphertext(branch)) {
    indexes.push({ name: columnIndexName(seed.slug, branch.alias), column: branch.alias })
  }
  if (hasBlindIndex(branch)) {
    indexes.push({ name: columnIndexName(seed.slug, `${branch.alias}_bidx`), column: `${branch.alias}_bidx` })
  }
  return indexes
}

/** Name of the index behind `policies.unique`, quoted. See {@link columnIndexName} for the separator. */
function uniqueIndexName(seed: Seed, alias: string): string {
  return `"uq_${seed.slug}:${alias}"`
}

/** Whether the branch has a column that carries a unique index. */
export function isUniqueBranch(branch: Branch): boolean {
  return branch.policies?.unique === true && !isMultiRelation(branch)
}

/** The column uniqueness is checked on: ciphertext is random, so an encrypted field uses its blind index. */
function uniqueColumn(branch: Branch): string {
  return hasBlindIndex(branch) ? `${branch.alias}_bidx` : branch.alias
}

/** Rows the unique index covers: trashed entries release their value, and empty is not a value. */
function uniquePredicate(column: string): string {
  return `deleted_at IS NULL AND ${column} IS NOT NULL AND ${column} <> ''`
}

/** `CREATE UNIQUE INDEX` for a `policies.unique` branch. */
export function generateUniqueIndex(seed: Seed, branch: Branch, column = uniqueColumn(branch)): string {
  return `CREATE UNIQUE INDEX IF NOT EXISTS ${uniqueIndexName(seed, branch.alias)} ON ${tableName(seed)}(${column}) WHERE ${uniquePredicate(column)};`
}

/** Drops the unique index of a column, if it has one. */
export function generateDropUniqueIndex(seed: Seed, alias: string): string {
  return `DROP INDEX IF EXISTS ${uniqueIndexName(seed, alias)};`
}

/**
 * Counts the values already held by more than one active entry, which would make
 * {@link generateUniqueIndex} fail. Yields a single `count` column.
 */
export function generateUniqueDuplicateCount(seed: Seed, branch: Branch): string {
  const column = uniqueColumn(branch)
  return `SELECT COUNT(*) AS count FROM (SELECT ${column} FROM ${tableName(seed)} WHERE ${uniquePredicate(column)} GROUP BY ${column} HAVING COUNT(*) > 1);`
}


/** `CREATE UNIQUE INDEX` on the slugs of active entries: a trashed one releases its slug for reuse. */
function generateSlugIndex(seed: Seed): string {
  return `CREATE UNIQUE INDEX IF NOT EXISTS "${slugIndexName(seed.slug)}" ON ${tableName(seed)}(slug) WHERE deleted_at IS NULL;`
}

/** Counts the slugs held by more than one active entry, over which the slug index cannot be built. */
export function generateDuplicateSlugCount(seed: Seed): string {
  return `SELECT COUNT(*) AS count FROM (SELECT slug FROM ${tableName(seed)} WHERE deleted_at IS NULL GROUP BY slug HAVING COUNT(*) > 1);`
}


/**
 * Drops the full-text search triggers of a seed and, when the database has it, its table with the row numbers of
 * its entries. The name alone is not enough: `fts_p_data` is also where SQLite keeps the search index of a seed
 * called `p`.
 */
export function generateDropFts(seed: Seed, state: Pick<SeedPhysicalState, 'tables'>): string[] {
  return [
    `DROP TRIGGER IF EXISTS fts_${seed.slug}_insert;`,
    `DROP TRIGGER IF EXISTS fts_${seed.slug}_update;`,
    `DROP TRIGGER IF EXISTS fts_${seed.slug}_delete;`,
    ...(state.tables.has(ftsTableName(seed))
      ? [
          `DROP TABLE IF EXISTS ${ftsTableName(seed)};`,
          // An index made by an earlier version has no row numbers, and the table may not exist yet.
          generateSearchRowTable(),
          `DELETE FROM ${SEARCH_ROW_TABLE} WHERE seed = '${seed.slug}';`,
        ]
      : []),
  ]
}


/** `DROP INDEX` for a name read from the database, quoted when it is not a plain identifier. */
export function generateDropIndex(name: string): string {
  const identifier = /^[A-Za-z0-9_]+$/.test(name) ? name : `"${name.replaceAll('"', '""')}"`
  return `DROP INDEX IF EXISTS ${identifier};`
}


/** The columns a field owns on a content table: its own and, unless another field has that alias, its blind index. */
export function fieldColumns(seed: Seed, alias: string): string[] {
  const blindIndex = `${alias}_bidx`
  return seed.branches.some(b => b.alias.toLowerCase() === blindIndex.toLowerCase()) ? [alias] : [alias, blindIndex]
}


/** The content and draft tables of the seed that hold `column`. */
function tablesWithColumn(seed: Seed, column: string, state: SeedPhysicalState): string[] {
  return [tableName(seed), draftTableName(seed)].filter(table => state.tables.get(table)?.has(column))
}


/**
 * Whether the engine made the index. One added by hand is not the engine's to remove: a rename carries it over
 * and SQLite refuses a drop. The engine only makes single-column indexes, under these prefixes; up to 0.13 the
 * separator of `idx_` was `_`.
 */
function isEngineIndex(seed: Seed, { name, table, columns }: PhysicalIndex): boolean {
  if (columns.length !== 1) return false
  if (table !== tableName(seed)) return name.startsWith('idx_rel_')
  return [`idx_${seed.slug}_`, `idx_${seed.slug}:`, `uq_${seed.slug}:`].some(prefix => name.startsWith(prefix))
}


/** Drops the engine's indexes on any of `columns` of the content table, under whatever alias they were named. */
export function generateDropIndexesOn(seed: Seed, columns: string[], state: SeedPhysicalState): string[] {
  return state.indexes
    .filter(index => index.table === tableName(seed) && isEngineIndex(seed, index) && columns.includes(index.columns[0]!))
    .map(index => generateDropIndex(index.name))
}


/**
 * Statements that detach columns from everything SQLite refuses to drop them from: the indexes covering them
 * and, when the full-text table holds one, that table and its triggers (rebuilt by `planFtsRebuild`).
 * What is there is read from the database, never from the field's current policies, which may have changed since.
 */
function generateColumnTeardown(seed: Seed, columns: string[], state: SeedPhysicalState): string[] {
  const indexed = state.tables.get(ftsTableName(seed))
  const stmts = generateDropIndexesOn(seed, columns, state)
  if (columns.some(column => indexed?.has(column))) stmts.push(...generateDropFts(seed, state))
  return stmts
}


/** Every index the definition asks for, on the content table and on the junction tables. */
function expectedIndexes(seed: Seed): PhysicalIndex[] {
  const table = tableName(seed)
  const onSystemColumns = [
    ...INDEXED_SYSTEM_COLUMNS.map(column => ({ name: columnIndexName(seed.slug, column), table, columns: [column] })),
    { name: slugIndexName(seed.slug), table, columns: ['slug'] },
  ]
  return [...onSystemColumns, ...seed.branches.flatMap(branch => {
    if (isMultiRelation(branch)) {
      const junction = junctionTableName(seed.slug, branch.alias)
      return [
        { name: junctionIndexName(junction, 'parent'), table: junction, columns: ['parent_id'] },
        { name: junctionIndexName(junction, 'target'), table: junction, columns: ['target_id'] },
      ]
    }
    const indexes = branchIndexes(seed, branch).map(i => ({ name: i.name, table, columns: [i.column] }))
    if (isUniqueBranch(branch)) indexes.push({ name: `uq_${seed.slug}:${branch.alias}`, table, columns: [uniqueColumn(branch)] })
    return indexes
  })]
}


/**
 * Drops the engine's indexes that stand in the way of the ones the definition asks for:
 * - one that holds an expected name on another column (left by a rename), since `IF NOT EXISTS` would skip it;
 * - one that covers an expected column under another name, now a duplicate;
 * - one on a column that holds ciphertext: it uses a random IV, so no lookup could ever match.
 */
export function generateStaleIndexDrops(seed: Seed, state: SeedPhysicalState): string[] {
  const expected = expectedIndexes(seed)
  const ciphertext = new Set(seed.branches.filter(storesCiphertext).map(b => b.alias))
  const covers = (a: PhysicalIndex, b: PhysicalIndex) => a.table === b.table && a.columns.join() === b.columns.join()
  return state.indexes
    .filter(index => {
      const sameName = expected.find(e => e.name === index.name)
      if (sameName) return !covers(sameName, index)
      if (!isEngineIndex(seed, index)) return false
      return expected.some(e => covers(e, index)) || (index.table === tableName(seed) && ciphertext.has(index.columns[0]!))
    })
    .map(index => generateDropIndex(index.name))
}


/** The indexes of one branch whose column the content table has once `columns` are its columns. */
function generateBranchIndexes(seed: Seed, branch: Branch, columns: ReadonlySet<string>): string[] {
  const stmts = branchIndexes(seed, branch)
    .filter(i => columns.has(i.column))
    .map(i => `CREATE INDEX IF NOT EXISTS "${i.name}" ON ${tableName(seed)}(${i.column});`)
  if (isUniqueBranch(branch) && columns.has(uniqueColumn(branch))) stmts.push(generateUniqueIndex(seed, branch))
  return stmts
}


/**
 * Generates SQL index statements for system fields (status, created_at)
 * and indexable branch columns.
 * 
 * @param seed The seed definition.
 * @returns An array of CREATE INDEX SQL statements.
 */
export function generateIndexes(seed: Seed): string[] {
  const table = tableName(seed)
  const plain = (name: string, column: string) => `CREATE INDEX IF NOT EXISTS "${name}" ON ${table}(${column});`
  return [
    ...INDEXED_SYSTEM_COLUMNS.map(column => plain(columnIndexName(seed.slug, column), column)),
    ...seed.branches.flatMap(branch => branchIndexes(seed, branch).map(({ name, column }) => plain(name, column))),
    ...seed.branches.filter(isUniqueBranch).map(branch => generateUniqueIndex(seed, branch)),
    generateSlugIndex(seed),
  ]
}


/**
 * Generates the FTS5 virtual table definition for indexable text/richtext branches.
 * 
 * @param seed The seed definition.
 * @returns The CREATE VIRTUAL TABLE SQL statement, or null if no branches are indexable.
 */
export function generateFtsTable(seed: Seed): string | null {
  const rtBranches = indexableSearchBranches(seed)
  if (rtBranches.length === 0) return null

  const ftsTable = ftsTableName(seed)
  const cols = rtBranches.map(b => `  ${b.alias}`).join(',\n')

  return [
    `CREATE VIRTUAL TABLE IF NOT EXISTS ${ftsTable} USING fts5(`,
    `  entry_id UNINDEXED,`,
    `${cols},`,
    `  tokenize = 'unicode61'`,
    `);`,
  ].join('\n')
}


/** Gives every indexed entry the number of its row in the full-text table. Shared by all seeds. */
const SEARCH_ROW_TABLE = 'search_rows'


/**
 * Generates the table that links an entry to its row in `fts_{slug}`. FTS5 finds a row by its text or by its
 * `rowid`: looking for `entry_id` reads the whole index. The `rowid` of the content table would not do, since
 * without an `INTEGER PRIMARY KEY` SQLite may renumber it in a `VACUUM` or a dump.
 *
 * @returns The CREATE TABLE SQL statement.
 */
export function generateSearchRowTable(): string {
  return [
    `CREATE TABLE IF NOT EXISTS ${SEARCH_ROW_TABLE} (`,
    `  id        INTEGER PRIMARY KEY,`,
    `  seed      TEXT NOT NULL,`,
    `  entry_id  TEXT NOT NULL,`,
    `  UNIQUE (seed, entry_id)`,
    `);`,
  ].join('\n')
}


/**
 * Fills the empty full-text table of a seed from its entries.
 *
 * @param seed The seed definition. Caller must have verified that it has searchable branches.
 * @returns The INSERT statements, in order.
 */
export function generateFtsBackfill(seed: Seed): string[] {
  const table = tableName(seed)
  const cols = indexableSearchBranches(seed).map(b => b.alias)
  return [
    // Left behind when the full-text table was dropped by hand, as an export of the database requires.
    `DELETE FROM ${SEARCH_ROW_TABLE} WHERE seed = '${seed.slug}';`,
    `INSERT INTO ${SEARCH_ROW_TABLE}(seed, entry_id) SELECT '${seed.slug}', id FROM ${table};`,
    `INSERT INTO ${ftsTableName(seed)}(${['rowid', 'entry_id', ...cols].join(', ')}) `
      + `SELECT ${['r.id', 'c.id', ...cols.map(c => `c.${c}`)].join(', ')} FROM ${table} c `
      + `JOIN ${SEARCH_ROW_TABLE} r ON r.seed = '${seed.slug}' AND r.entry_id = c.id;`,
  ]
}


/**
 * Generates FTS5 triggers (insert, update, delete) to keep the FTS virtual table synchronized. They need the
 * table of {@link generateSearchRowTable}.
 * 
 * @param seed The seed definition.
 * @returns An array of CREATE TRIGGER SQL statements.
 */
export function generateFtsTriggers(seed: Seed): string[] {
  const rtBranches = indexableSearchBranches(seed)
  if (rtBranches.length === 0) return []

  const table = tableName(seed)
  const ftsTable = ftsTableName(seed)
  const slug = seed.slug
  const cols = rtBranches.map(b => b.alias)
  const ftsColList = ['rowid', 'entry_id', ...cols].join(', ')
  const newValList = ['id', 'new.id', ...cols.map(c => `new.${c}`)].join(', ')
  const rowOf = (entry: 'new' | 'old') => `${SEARCH_ROW_TABLE} WHERE seed = '${slug}' AND entry_id = ${entry}.id`

  return [
    [
      `CREATE TRIGGER IF NOT EXISTS fts_${slug}_insert`,
      `AFTER INSERT ON ${table} BEGIN`,
      `  INSERT INTO ${SEARCH_ROW_TABLE}(seed, entry_id) VALUES ('${slug}', new.id);`,
      `  INSERT INTO ${ftsTable}(${ftsColList}) SELECT ${newValList} FROM ${rowOf('new')};`,
      `END;`,
    ].join('\n'),
    [
      `CREATE TRIGGER IF NOT EXISTS fts_${slug}_update`,
      `AFTER UPDATE OF ${cols.join(', ')} ON ${table} BEGIN`,
      `  UPDATE ${ftsTable} SET ${cols.map(c => `${c} = new.${c}`).join(', ')} WHERE rowid = (SELECT id FROM ${rowOf('old')});`,
      `END;`,
    ].join('\n'),
    [
      `CREATE TRIGGER IF NOT EXISTS fts_${slug}_delete`,
      `AFTER DELETE ON ${table} BEGIN`,
      `  DELETE FROM ${ftsTable} WHERE rowid = (SELECT id FROM ${rowOf('old')});`,
      `  DELETE FROM ${rowOf('old')};`,
      `END;`,
    ].join('\n'),
  ]
}


/**
 * Generates the SQL `CREATE TABLE IF NOT EXISTS vector_{slug}` statement
 * for indexable text/richtext branches.
 * 
 * @param seed The seed definition.
 * @returns The CREATE TABLE SQL statement, or null if no branches are indexable.
 */
export function generateVectorTable(seed: Seed): string | null {
  const rtBranches = indexableSearchBranches(seed)
  if (rtBranches.length === 0) return null
  const table = vectorTableName(seed)
  return [
    `CREATE TABLE IF NOT EXISTS ${table} (`,
    `  entry_id TEXT NOT NULL PRIMARY KEY REFERENCES content_${seed.slug}(id) ON DELETE CASCADE,`,
    `  vector   BLOB NOT NULL`,
    `);`,
  ].join('\n')
}


/**
 * Expected database schema column interface.
 */
export interface SchemaColumn {
  /** Column name. */
  name: string
  /** SQLite storage type. */
  sqlType: 'TEXT' | 'REAL' | 'INTEGER'
  /** Whether the column is NOT NULL. */
  notNull: boolean
  /** Whether the column is the PRIMARY KEY. */
  isPk: boolean
}


/**
 * Returns the list of expected columns for a Seed's table.
 * Used to compare current vs expected schema (diffing).
 * 
 * @param seed The seed definition.
 * @returns The array of expected schema columns.
 */
export function getExpectedColumns(seed: Seed): SchemaColumn[] {
  const branchCols: SchemaColumn[] = []
  for (const b of seed.branches) {
    if (isMultiRelation(b)) continue
    branchCols.push({
      name:    b.alias,
      sqlType: sqlTypeOf(b),
      // A required field is enforced by a trigger, see `generateWriteRules`.
      notNull: false,
      isPk:    false,
    })
    if (hasBlindIndex(b)) {
      branchCols.push({
        name:    `${b.alias}_bidx`,
        sqlType: 'TEXT',
        notNull: false,
        isPk:    false,
      })
    }
  }

  return [
    { name: 'id',         sqlType: 'TEXT',    notNull: true,  isPk: true  },
    { name: 'slug',       sqlType: 'TEXT',    notNull: true,  isPk: false },
    { name: 'status',     sqlType: 'TEXT',    notNull: true,  isPk: false },
    ...branchCols,
    { name: 'created_at', sqlType: 'INTEGER', notNull: true,  isPk: false },
    { name: 'updated_at', sqlType: 'INTEGER', notNull: true,  isPk: false },
    { name: 'deleted_at', sqlType: 'INTEGER', notNull: false, isPk: false },
  ]
}


/**
 * Returns the junction table name for a many-to-many relation branch.
 * Format: `rel_<seedSlug>_<branchAlias>`.
 * 
 * @param seedSlug The slug of the parent Seed.
 * @param branchAlias The alias of the relation branch.
 * @returns The junction table name.
 */
export function junctionTableName(seedSlug: string, branchAlias: string): string {
  return `rel_${seedSlug}_${branchAlias}`
}


/**
 * Generates `CREATE TABLE IF NOT EXISTS rel_<seed>_<alias>` statement for a multi-relation branch.
 * 
 * @param seed The parent seed definition.
 * @param branch The multi-relation branch definition.
 * @throws {Error} If called on a non-multi-relation branch or if `targetSeed` is missing.
 * @returns The CREATE TABLE SQL statement.
 */
export function generateJunctionTable(seed: Seed, branch: Branch): string {
  if (!isMultiRelation(branch)) {
    throw new Error(`Branch "${branch.alias}" is not a multi-relation`)
  }
  const targetReference = referenceClause(branch)
  const table = junctionTableName(seed.slug, branch.alias)
  return [
    `CREATE TABLE IF NOT EXISTS ${table} (`,
    `  parent_id  TEXT NOT NULL REFERENCES content_${seed.slug}(id)    ON DELETE CASCADE,`,
    `  target_id  TEXT NOT NULL ${targetReference},`,
    `  position   INTEGER NOT NULL DEFAULT 0,`,
    `  created_at INTEGER NOT NULL DEFAULT (unixepoch()),`,
    `  PRIMARY KEY (parent_id, target_id)`,
    `);`,
  ].join('\n')
}


/**
 * Generates the two B-tree indexes for a junction table:
 * one on `parent_id` (listing entries by parent) and one on `target_id` (handling cascade checks from target side).
 * 
 * @param seed The parent seed definition.
 * @param branch The multi-relation branch definition.
 * @returns An array of CREATE INDEX SQL statements.
 */
export function generateJunctionIndexes(seed: Seed, branch: Branch): string[] {
  const table = junctionTableName(seed.slug, branch.alias)
  return [
    `CREATE INDEX IF NOT EXISTS "${junctionIndexName(table, 'parent')}" ON ${table}(parent_id);`,
    `CREATE INDEX IF NOT EXISTS "${junctionIndexName(table, 'target')}" ON ${table}(target_id);`,
  ]
}


/**
 * Generates the drafts junction table `rel_<seed>_<alias>_drafts` for a many-to-many relation branch.
 * 
 * @param seed The parent seed definition.
 * @param branch The multi-relation branch definition.
 * @returns The CREATE TABLE SQL statement, or null if drafts are disabled.
 */
export function generateJunctionDraftTable(seed: Seed, branch: Branch): string | null {
  if (!seed.allowDrafts) return null
  if (!isMultiRelation(branch)) return null
  const table = `${junctionTableName(seed.slug, branch.alias)}_drafts`
  const mainDraftTable = `content_${seed.slug}_drafts`
  return [
    `CREATE TABLE IF NOT EXISTS ${table} (`,
    `  entry_id   TEXT NOT NULL REFERENCES ${mainDraftTable}(entry_id) ON DELETE CASCADE,`,
    `  target_id  TEXT NOT NULL,`,
    `  position   INTEGER NOT NULL DEFAULT 0,`,
    `  PRIMARY KEY (entry_id, target_id)`,
    `);`,
  ].join('\n')
}


/** Whether the draft junction table of `junction` exists. The same name may be the live table of another relation. */
function hasDraftJunction(junction: string, state: Pick<SeedPhysicalState, 'tables'>): boolean {
  const columns = state.tables.get(`${junction}_drafts`)
  return columns !== undefined && isDraftJunction(columns)
}

/** Whether a table with these columns holds the drafts of a type: a content table has an `id`. */
export function isDraftTable(columns: ReadonlySet<string>): boolean {
  return columns.has('entry_id') && !columns.has('id')
}

/** Whether a table with these columns holds the drafts of a relation: a live junction table has a `parent_id`. */
export function isDraftJunction(columns: ReadonlySet<string>): boolean {
  return columns.has('entry_id') && !columns.has('parent_id')
}


/**
 * Returns every statement needed to fully remove a content type: the main table, the drafts table, the full-text
 * search table and triggers, and the junction tables.
 *
 * Only tables in `state` are dropped, whatever the definition says now: one left by an earlier definition (drafts
 * since turned off) would be reused by the next seed with this slug, while one that only shares the name belongs
 * to another seed.
 *
 * @param seed The seed definition.
 * @param state What the database holds for the seed.
 * @returns An array of DROP TABLE / DROP TRIGGER SQL statements.
 */
export function generateDropTable(seed: Seed, state: Pick<SeedPhysicalState, 'tables'>): string[] {
  const drop = (table: string) => (state.tables.has(table) ? [`DROP TABLE IF EXISTS ${table};`] : [])
  return [
    ...seed.branches.filter(isMultiRelation).flatMap(b => generateDropJunction(junctionTableName(seed.slug, b.alias), state)),
    ...drop(draftTableName(seed)),
    ...generateDropFts(seed, state),
    `DROP TABLE IF EXISTS ${vectorTableName(seed)};`,
    ...drop(tableName(seed)),
  ]
}

function generateDropJunction(junction: string, state: Pick<SeedPhysicalState, 'tables'>): string[] {
  return [
    ...(hasDraftJunction(junction, state) ? [`DROP TABLE IF EXISTS ${junction}_drafts;`] : []),
    ...(state.tables.has(junction) ? [`DROP TABLE IF EXISTS ${junction};`] : []),
  ]
}


/**
 * What a field that goes away, or takes another name, gives back to the field it shared storage with. Seeds saved
 * by an earlier version may hold such a pair:
 * - relations `b` and `b_drafts`: the drafts of `b` never had a table of their own;
 * - a field named like the blind index of an encrypted one: that field needs its column back, to be filled by the
 *   privacy repair.
 */
function generateReleasedStorage(seed: Seed, alias: string, state: SeedPhysicalState): string[] {
  const rest: Seed = { ...seed, branches: seed.branches.filter(b => b.alias !== alias) }
  const branch = seed.branches.find(b => b.alias === alias)
  if (branch && isMultiRelation(branch)) {
    return rest.branches
      .filter(b => isMultiRelation(b) && `${b.alias}_drafts`.toLowerCase() === alias.toLowerCase())
      .flatMap(b => generateJunctionDraftTable(seed, b) ?? [])
  }
  const owner = blindIndexOwner(rest, alias)
  if (!owner) return []
  const column = `${owner.alias}_bidx`
  return [
    ...tablesWithColumn(seed, alias, state).map(table => `ALTER TABLE ${table} ADD COLUMN ${column} TEXT;`),
    ...generateBranchIndexes(seed, owner, new Set([...(state.tables.get(tableName(seed)) ?? []), column])),
  ]
}


/**
 * Returns the `DROP COLUMN` SQL statements for removing a single field.
 * Drops the junction table for multi-relations, or alters the tables to drop the column (and its blind index).
 * 
 * @param seed The seed definition.
 * @param alias The alias of the branch to drop.
 * @param state What the database holds for the seed.
 * @returns An array of SQL statements.
 */
export function generateDropColumn(seed: Seed, alias: string, state: SeedPhysicalState): string[] {
  const branch = seed.branches.find(b => b.alias === alias)

  if (branch && isMultiRelation(branch)) {
    return [...generateDropJunction(junctionTableName(seed.slug, alias), state), ...generateReleasedStorage(seed, alias, state)]
  }

  const columns = fieldColumns(seed, alias)
  const stmts = generateColumnTeardown(seed, columns, state)
  for (const column of columns) {
    stmts.push(...tablesWithColumn(seed, column, state).map(table => `ALTER TABLE ${table} DROP COLUMN ${column};`))
  }
  return [...stmts, ...generateReleasedStorage(seed, alias, state)]
}

/**
 * Returns the SQL statements that drop an orphan column: one left in the physical table after its
 * branch was removed from the definition. Removes whatever covers it first, since SQLite refuses to
 * drop an indexed column.
 *
 * @param seed The seed definition (the column must not belong to it).
 * @param column The orphan column name.
 * @param state What the database holds for the seed.
 * @returns An array of SQL statements.
 */
export function generateDropOrphanColumn(seed: Seed, column: string, state: SeedPhysicalState): string[] {
  return [
    ...generateColumnTeardown(seed, [column], state),
    ...tablesWithColumn(seed, column, state).map(table => `ALTER TABLE ${table} DROP COLUMN ${column};`),
  ]
}


/**
 * Returns the `RENAME COLUMN` SQL statements for renaming a field's alias.
 * For a multi-relation branch, renames the junction table (+ drafts junction table) instead.
 * The blind index column and every index follow the new alias: they are named after it, so left under the
 * old one a later change could not find them, and a new field with that alias could not create its own.
 * 
 * @param seed The seed definition.
 * @param from The old alias.
 * @param to The new alias.
 * @param state What the database holds for the seed.
 * @returns An array of SQL statements.
 */
export function generateRenameColumn(seed: Seed, from: string, to: string, state: SeedPhysicalState): string[] {
  const branch = seed.branches.find(b => b.alias === from)

  if (branch && isMultiRelation(branch)) {
    const oldJt = junctionTableName(seed.slug, from)
    const newJt = junctionTableName(seed.slug, to)
    const renamed = { ...branch, alias: to }
    // SQLite ignores the case of a table name and refuses to rename a table to the name it already has.
    const rename = (suffix: string) =>
      oldJt.toLowerCase() === newJt.toLowerCase() ? [] : [`ALTER TABLE ${oldJt}${suffix} RENAME TO ${newJt}${suffix};`]
    const draftTable = generateJunctionDraftTable(seed, renamed)
    const missingDrafts = draftTable ? [draftTable] : []
    const stale = state.indexes.filter(index => index.table === oldJt && isEngineIndex(seed, index))
    return [
      ...rename(''),
      ...(hasDraftJunction(oldJt, state) ? rename('_drafts') : missingDrafts),
      ...stale.map(index => generateDropIndex(index.name)),
      // The new names may still sit on a table renamed away from this alias.
      ...(['parent', 'target'] as const).map(side => generateDropIndex(junctionIndexName(newJt, side))),
      ...generateJunctionIndexes(seed, renamed),
      ...generateReleasedStorage(seed, from, state),
    ]
  }

  const renamedSeed: Seed = { ...seed, branches: seed.branches.map(b => (b.alias === from ? { ...b, alias: to } : b)) }
  const newColumns = fieldColumns(renamedSeed, to)
  const renames = fieldColumns(seed, from).map((column, i): [string, string] => [column, newColumns[i] ?? column])

  const stmts = generateDropIndexesOn(seed, renames.map(([column]) => column), state)
  const columns = new Set(state.tables.get(tableName(seed)))
  for (const [column, target] of renames) {
    stmts.push(...tablesWithColumn(seed, column, state).map(table => `ALTER TABLE ${table} RENAME COLUMN ${column} TO ${target};`))
    if (columns.delete(column)) columns.add(target)
  }
  if (branch) {
    stmts.push(
      ...generateStaleIndexDrops(renamedSeed, state),
      ...generateBranchIndexes(seed, { ...branch, alias: to }, columns),
    )
  }
  return [...stmts, ...generateReleasedStorage(seed, from, state)]
}


/**
 * Replaces a column with one of another definition, holding `value` for every row. The only way to change a column
 * on D1: dropping the table to rebuild it would cascade into the rows that reference it.
 * The caller detaches the column first (`generateColumnTeardown`).
 */
function generateColumnRebuild(table: string, alias: string, definition: string, value: string): string[] {
  const tmp = `__retype_${alias}`
  return [
    `ALTER TABLE ${table} ADD COLUMN ${tmp} ${definition};`,
    `UPDATE ${table} SET ${tmp} = ${value};`,
    `ALTER TABLE ${table} DROP COLUMN ${alias};`,
    `ALTER TABLE ${table} RENAME COLUMN ${tmp} TO ${alias};`,
  ]
}


/**
 * Frees the columns an earlier version created `NOT NULL` once their field is not required, or not defined, any
 * more: a create that leaves the value out would fail. Every stored value is copied as it is.
 *
 * @param seed The seed definition being applied.
 * @param state What the database holds for the seed.
 * @param previous The stored definition, which still tells the type of a field being removed.
 * @returns The statements, and whether they removed the full-text table. The indexes have to be created again.
 */
export function generateRelaxedColumns(seed: Seed, state: SeedPhysicalState, previous?: Seed | null): { statements: string[]; droppedFts: boolean } {
  const defined = new Set(seed.branches.map(branch => branch.alias))
  const removed = (previous?.branches ?? []).filter(branch => !defined.has(branch.alias))
  const relaxed = [...seed.branches.filter(branch => !branch.requiredOnCreate), ...removed]
    .filter(branch => !isMultiRelation(branch) && state.notNullColumns.has(branch.alias))
  const indexed = state.tables.get(ftsTableName(seed))
  return {
    statements: relaxed.flatMap(branch => [
      ...generateColumnTeardown(seed, [branch.alias], state),
      ...generateColumnRebuild(tableName(seed), branch.alias, columnDefinition(branch), branch.alias),
    ]),
    droppedFts: relaxed.some(branch => indexed?.has(branch.alias)),
  }
}


/** The stored branch a retype starts from. */
function retypeSource(seed: Seed, target: Branch): Branch {
  if (isMultiRelation(target)) {
    throw new Error(`Branch "${target.alias}" is a multi-relation and has no column to retype`)
  }
  const source = seed.branches.find(branch => branch.alias === target.alias)
  if (!source) throw new Error(`Branch "${target.alias}" is not in seed "${seed.slug}"`)
  return source
}


/**
 * Returns the statements that change a column's SQL type in place, converting every value with `retypeExpression`.
 * 
 * A value that cannot be converted makes the batch fail: {@link generateRetypeBlockers} finds them beforehand, but
 * an entry can still be written between that check and this change.
 *
 * @param seed The seed definition, still carrying the old type.
 * @param branch The target branch definition (carrying the new type).
 * @param state What the database holds for the seed.
 * @throws {Error} If called on a multi-relation branch.
 * @returns An array of SQL statements.
 */
export function generateRetypeColumn(seed: Seed, branch: Branch, state: SeedPhysicalState): string[] {
  const source = retypeSource(seed, branch)
  const alias = branch.alias
  // json('') is malformed: outside a trigger it is how a statement can refuse a row.
  const value = `CASE WHEN ${alias} IS NOT NULL THEN ifnull(${retypeExpression(source, branch, alias)}, json('')) END`

  const stmts = generateColumnTeardown(seed, fieldColumns(seed, alias), state)
  for (const table of tablesWithColumn(seed, alias, state)) {
    const definition = table === tableName(seed) ? columnDefinition(branch) : sqlTypeOf(branch)
    stmts.push(...generateColumnRebuild(table, alias, definition, value))
  }
  stmts.push(...generateBranchIndexes(seed, branch, new Set(state.tables.get(tableName(seed)))))
  return stmts
}


/** A query for the entries that stop a retype. Rows are `{ id, total }`: at most {@link RETYPE_BLOCKER_LIMIT}, out of `total`. */
export interface RetypeBlockerQuery {
  /** `value`: the new type cannot hold it. `duplicate`: it would equal the value of another entry of a unique field. */
  reason: 'value' | 'duplicate'
  table: 'live' | 'drafts'
  sql: string
}

/** Entries a {@link RetypeBlockerQuery} names. */
export const RETYPE_BLOCKER_LIMIT = 20

/**
 * Queries for the entries whose value keeps {@link generateRetypeColumn} from running. Nothing is written when one
 * of them returns a row.
 *
 * @param seed The seed definition, still carrying the old type.
 * @param branch The target branch definition (carrying the new type).
 * @param state What the database holds for the seed.
 * @throws {Error} If called on a multi-relation branch.
 */
export function generateRetypeBlockers(seed: Seed, branch: Branch, state: SeedPhysicalState): RetypeBlockerQuery[] {
  const alias = branch.alias
  const converted = retypeExpression(retypeSource(seed, branch), branch, alias)
  const live = tableName(seed)
  const query = (table: string, where: string): string =>
    `SELECT ${table === live ? 'id' : 'entry_id'} AS id, COUNT(*) OVER () AS total FROM ${table} WHERE ${where} ORDER BY 1 LIMIT ${RETYPE_BLOCKER_LIMIT};`

  const queries = tablesWithColumn(seed, alias, state).map((table): RetypeBlockerQuery => ({
    reason: 'value',
    table: table === live ? 'live' : 'drafts',
    sql: query(table, `${alias} IS NOT NULL AND ${converted} IS NULL`),
  }))
  // `1.5` and `1.50` are two texts and one number. A blind index is not rebuilt, so it cannot start to collide.
  if (isUniqueBranch(branch) && !hasBlindIndex(branch) && state.tables.get(live)?.has('deleted_at')) {
    const active = `SELECT ${converted} AS value FROM ${live} WHERE deleted_at IS NULL`
    const shared = `SELECT value FROM (${active}) WHERE value IS NOT NULL AND value <> '' GROUP BY value HAVING COUNT(*) > 1`
    queries.push({ reason: 'duplicate', table: 'live', sql: query(live, `deleted_at IS NULL AND ${converted} IN (${shared})`) })
  }
  return queries
}


/**
 * Additive statements that upgrade a table predating universal soft delete.
 *
 * On a pre-existing table the inline `slug … UNIQUE` survives as a sqlite_autoindex that
 * SQLite cannot drop via ALTER; there the partial index is redundant, and the `_old_<ms>`
 * slug rename on soft delete is what frees the slug. Callers decide when to emit these.
 */
export function generateEnableSoftDelete(seed: Seed): string[] {
  const table = tableName(seed)
  return [
    `ALTER TABLE ${table} ADD COLUMN deleted_at INTEGER;`,
    `CREATE INDEX IF NOT EXISTS "${columnIndexName(seed.slug, 'deleted_at')}" ON ${table}(deleted_at);`,
    generateSlugIndex(seed),
  ]
}
