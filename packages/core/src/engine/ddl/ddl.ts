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
import type { PhysicalIndex, SeedPhysicalState } from './physical-state.js'


/**
 * Helper function to determine if a branch requires a blind index column.
 * Returns true if storage classification is 'encrypt' and filtering is not explicitly disabled.
 */
export function hasBlindIndex(branch: Branch): boolean {
  const resolved = resolveClassification(branch)
  return resolved.storage === 'encrypt' && branch.policies?.filter !== false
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


/** The value check of a boolean column. Sealed values are stored as text, which it would refuse. */
function booleanCheck(branch: Branch): string {
  if (branch.type !== 'boolean' || resolveClassification(branch).storage !== 'plain') return ''
  return ` CHECK (${branch.alias} IN (0, 1))`
}


/** `REFERENCES content_{target}(id) ON DELETE …` for a relation branch. */
function referenceClause(branch: Branch, defaultRule: NonNullable<Branch['onDelete']>): string {
  if (!branch.targetSeed) {
    throw new Error(`Branch "${branch.alias}" is of type 'relation' but has no targetSeed`)
  }
  if (!SEED_SLUG_RE.test(branch.targetSeed)) {
    throw new Error(`Branch "${branch.alias}" has an invalid targetSeed`)
  }
  const rule = branch.onDelete ?? defaultRule
  if (!ON_DELETE_RULES.has(rule)) {
    throw new Error(`Branch "${branch.alias}" has an unknown onDelete rule`)
  }
  return `REFERENCES content_${branch.targetSeed}(id) ON DELETE ${rule}`
}


/**
 * System-defined columns that exist on all content tables.
 */
export const SYSTEM_COLUMNS = new Set(['id', 'slug', 'status', 'created_at', 'updated_at', 'deleted_at'])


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
export function ftsTableName(seed: Seed): string {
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
export function indexableSearchBranches(seed: Seed): Branch[] {
  return seed.branches.filter(b => {
    if (b.type !== 'text' && b.type !== 'richtext') return false
    const { search, public: isPublic } = resolvePolicies(b)
    return search && isPublic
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
  return ` ${referenceClause(branch, 'SET NULL')}`
}


/**
 * Generates the SQL `CREATE TABLE IF NOT EXISTS content_{slug}` statement
 * with system columns and one column per branch.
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
    let col = `  ${branch.alias}  ${sqlTypeOf(branch)}`
    if (branch.requiredOnCreate) col += ' NOT NULL'
    col += booleanCheck(branch)
    col += buildForeignKeyClause(branch)
    lines.push(col + ',')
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


/** The columns a draft table holds for the branches: no NOT NULL and no foreign key, a draft may be incomplete. */
function draftBranchColumns(seed: Seed): { name: string; definition: string }[] {
  return seed.branches.flatMap(branch => {
    if (isMultiRelation(branch)) return []
    const column = { name: branch.alias, definition: `${sqlTypeOf(branch)}${booleanCheck(branch)}` }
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
  const sqlType = sqlTypeOf(branch)
  return `ALTER TABLE ${tableName(seed)} ADD COLUMN ${branch.alias} ${sqlType}${buildForeignKeyClause(branch)};`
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


/** Name of the index on a branch's own column. */
function valueIndexName(seed: Seed, alias: string): string {
  return `idx_${seed.slug}_${alias}`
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
    indexes.push({ name: valueIndexName(seed, branch.alias), column: branch.alias })
  }
  if (hasBlindIndex(branch)) {
    indexes.push({ name: `idx_${seed.slug}_${branch.alias}_bidx`, column: `${branch.alias}_bidx` })
  }
  return indexes
}

/**
 * Drops the value index of every encrypted branch. Versions up to 0.13.0 created one on the ciphertext, and a
 * plain branch that becomes encrypted leaves its own behind. Dropping an index never touches data.
 */
export function generateDropCiphertextIndexes(seed: Seed): string[] {
  return seed.branches
    .filter(storesCiphertext)
    .map(branch => `DROP INDEX IF EXISTS ${valueIndexName(seed, branch.alias)};`)
}


/**
 * Name of the index behind `policies.unique`, quoted. `:` cannot occur in a slug or alias, so two branches
 * never share a name: with `_`, `IF NOT EXISTS` could silently skip a constraint.
 */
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


/** Drops the full-text search triggers and table of a seed. */
export function generateDropFts(seed: Seed): string[] {
  return [
    `DROP TRIGGER IF EXISTS fts_${seed.slug}_insert;`,
    `DROP TRIGGER IF EXISTS fts_${seed.slug}_update;`,
    `DROP TRIGGER IF EXISTS fts_${seed.slug}_delete;`,
    `DROP TABLE IF EXISTS ${ftsTableName(seed)};`,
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
  return seed.branches.some(b => b.alias === blindIndex) ? [alias] : [alias, blindIndex]
}


/** The content and draft tables of the seed that hold `column`. */
function tablesWithColumn(seed: Seed, column: string, state: SeedPhysicalState): string[] {
  return [tableName(seed), draftTableName(seed)].filter(table => state.tables.get(table)?.has(column))
}


/**
 * Drops the engine's indexes on any of `columns` of the content table, under whatever alias they were named.
 * An index added by hand is not the engine's to remove: a rename carries it over and SQLite refuses a drop.
 */
export function generateDropIndexesOn(seed: Seed, columns: string[], state: SeedPhysicalState): string[] {
  const table = tableName(seed)
  // The engine only makes single-column indexes, under these two prefixes.
  const isEngineIndex = (index: PhysicalIndex) =>
    index.columns.length === 1 && (index.name.startsWith(`idx_${seed.slug}_`) || index.name.startsWith(`uq_${seed.slug}:`))
  return state.indexes
    .filter(index => index.table === table && isEngineIndex(index) && columns.includes(index.columns[0]!))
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
  if (columns.some(column => indexed?.has(column))) stmts.push(...generateDropFts(seed))
  return stmts
}


/** Every index the definition asks for on a branch column or a junction table. */
function branchIndexDefinitions(seed: Seed): PhysicalIndex[] {
  const table = tableName(seed)
  return seed.branches.flatMap(branch => {
    if (isMultiRelation(branch)) {
      const junction = junctionTableName(seed.slug, branch.alias)
      return [
        { name: `idx_${junction}_parent`, table: junction, columns: ['parent_id'] },
        { name: `idx_${junction}_target`, table: junction, columns: ['target_id'] },
      ]
    }
    const indexes = branchIndexes(seed, branch).map(i => ({ name: i.name, table, columns: [i.column] }))
    if (isUniqueBranch(branch)) indexes.push({ name: `uq_${seed.slug}:${branch.alias}`, table, columns: [uniqueColumn(branch)] })
    return indexes
  })
}


/**
 * `CREATE INDEX IF NOT EXISTS` is silently skipped when the name is taken, so a name the database holds on
 * another column (left by a rename, or by a field that became encrypted) is freed first.
 */
export function generateFreeIndexNames(seed: Seed, state: SeedPhysicalState): string[] {
  return branchIndexDefinitions(seed).flatMap(expected => {
    const held = state.indexes.find(index => index.name === expected.name)
    if (!held || (held.table === expected.table && held.columns.join() === expected.columns.join())) return []
    // The indexes on system columns are named like field indexes and must stay.
    return held.columns.some(column => SYSTEM_COLUMNS.has(column)) ? [] : [generateDropIndex(held.name)]
  })
}


/** The indexes of one branch whose column the content table has once `columns` are its columns. */
function generateBranchIndexes(seed: Seed, branch: Branch, columns: ReadonlySet<string>): string[] {
  const stmts = branchIndexes(seed, branch)
    .filter(i => columns.has(i.column))
    .map(i => `CREATE INDEX IF NOT EXISTS ${i.name} ON ${tableName(seed)}(${i.column});`)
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
  const slug = seed.slug
  const indexes: string[] = [
    `CREATE INDEX IF NOT EXISTS idx_${slug}_status ON ${table}(status);`,
    `CREATE INDEX IF NOT EXISTS idx_${slug}_created_at ON ${table}(created_at);`,
  ]

  for (const branch of seed.branches) {
    for (const { name, column } of branchIndexes(seed, branch)) {
      indexes.push(`CREATE INDEX IF NOT EXISTS ${name} ON ${table}(${column});`)
    }
  }

  indexes.push(`CREATE INDEX IF NOT EXISTS idx_${slug}_deleted_at ON ${table}(deleted_at);`)
  for (const branch of seed.branches) {
    if (isUniqueBranch(branch)) indexes.push(generateUniqueIndex(seed, branch))
  }
  // Active rows only: a trashed row releases its slug for reuse (feature brief §4).
  indexes.push(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_${slug}_slug_active ON ${table}(slug) WHERE deleted_at IS NULL;`
  )

  return indexes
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


/**
 * Generates FTS5 triggers (insert, update, delete) to keep the FTS virtual table synchronized.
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
  const ftsColList = ['entry_id', ...cols].join(', ')
  const newValList = ['new.id', ...cols.map(c => `new.${c}`)].join(', ')

  return [
    [
      `CREATE TRIGGER IF NOT EXISTS fts_${slug}_insert`,
      `AFTER INSERT ON ${table} BEGIN`,
      `  INSERT INTO ${ftsTable}(${ftsColList}) VALUES (${newValList});`,
      `END;`,
    ].join('\n'),
    [
      `CREATE TRIGGER IF NOT EXISTS fts_${slug}_update`,
      `AFTER UPDATE OF ${cols.join(', ')} ON ${table} BEGIN`,
      `  DELETE FROM ${ftsTable} WHERE entry_id = old.id;`,
      `  INSERT INTO ${ftsTable}(${ftsColList}) VALUES (${newValList});`,
      `END;`,
    ].join('\n'),
    [
      `CREATE TRIGGER IF NOT EXISTS fts_${slug}_delete`,
      `AFTER DELETE ON ${table} BEGIN`,
      `  DELETE FROM ${ftsTable} WHERE entry_id = old.id;`,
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
      notNull: b.requiredOnCreate ?? false,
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
  const targetReference = referenceClause(branch, 'CASCADE')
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
    `CREATE INDEX IF NOT EXISTS idx_${table}_parent ON ${table}(parent_id);`,
    `CREATE INDEX IF NOT EXISTS idx_${table}_target ON ${table}(target_id);`,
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


/**
 * Returns every `DROP TABLE IF EXISTS` needed to fully remove a content type:
 * the main table, the drafts table (if drafts enabled), full-text search table/triggers, and junction tables.
 * 
 * @param seed The seed definition.
 * @returns An array of DROP TABLE / DROP TRIGGER SQL statements.
 */
export function generateDropTable(seed: Seed): string[] {
  const stmts: string[] = []

  for (const branch of seed.branches) {
    if (!isMultiRelation(branch)) continue
    const jt = junctionTableName(seed.slug, branch.alias)
    stmts.push(`DROP TABLE IF EXISTS ${jt}_drafts;`)
    stmts.push(`DROP TABLE IF EXISTS ${jt};`)
  }

  // Unconditional: a table left by an earlier definition (drafts since turned off, a field since made private)
  // would be reused by the next seed with this slug.
  stmts.push(`DROP TABLE IF EXISTS ${draftTableName(seed)};`)
  stmts.push(...generateDropFts(seed))
  stmts.push(`DROP TABLE IF EXISTS ${vectorTableName(seed)};`)

  stmts.push(`DROP TABLE IF EXISTS ${tableName(seed)};`)
  return stmts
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
    const jt = junctionTableName(seed.slug, alias)
    return [
      `DROP TABLE IF EXISTS ${jt}_drafts;`,
      `DROP TABLE IF EXISTS ${jt};`,
    ]
  }

  const columns = fieldColumns(seed, alias)
  const stmts = generateColumnTeardown(seed, columns, state)
  for (const column of columns) {
    stmts.push(...tablesWithColumn(seed, column, state).map(table => `ALTER TABLE ${table} DROP COLUMN ${column};`))
  }
  return stmts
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
    const stmts = [`ALTER TABLE ${oldJt} RENAME TO ${newJt};`]
    if (state.tables.has(`${oldJt}_drafts`)) {
      stmts.push(`ALTER TABLE ${oldJt}_drafts RENAME TO ${newJt}_drafts;`)
    }
    const renamed = { ...branch, alias: to }
    const stale = state.indexes.filter(index => index.table === oldJt && /^idx_rel_.+_(parent|target)$/.test(index.name))
    stmts.push(
      ...stale.map(index => generateDropIndex(index.name)),
      // The new names may still sit on a table renamed away from this alias.
      ...[`idx_${newJt}_parent`, `idx_${newJt}_target`].map(generateDropIndex),
      ...generateJunctionIndexes(seed, renamed),
    )
    return stmts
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
      ...generateFreeIndexNames(renamedSeed, state),
      ...generateBranchIndexes(seed, { ...branch, alias: to }, columns),
    )
  }
  return stmts
}


/**
 * Returns the statements that change a column's SQL type in place using CAST, bypassing SQLite rebuild limitations.
 * 
 * @param seed The seed definition.
 * @param branch The target branch definition (carrying the new type).
 * @param state What the database holds for the seed.
 * @throws {Error} If called on a multi-relation branch.
 * @returns An array of SQL statements.
 */
export function generateRetypeColumn(seed: Seed, branch: Branch, state: SeedPhysicalState): string[] {
  if (isMultiRelation(branch)) {
    throw new Error(`Branch "${branch.alias}" is a multi-relation and has no column to retype`)
  }
  const sqlType = sqlTypeOf(branch)
  const alias = branch.alias
  const tmp = `__retype_${alias}`

  const rebuild = (table: string): string[] => [
    `ALTER TABLE ${table} ADD COLUMN ${tmp} ${sqlType};`,
    `UPDATE ${table} SET ${tmp} = CAST(${alias} AS ${sqlType});`,
    `ALTER TABLE ${table} DROP COLUMN ${alias};`,
    `ALTER TABLE ${table} RENAME COLUMN ${tmp} TO ${alias};`,
  ]

  const stmts = generateColumnTeardown(seed, fieldColumns(seed, alias), state)
  stmts.push(...tablesWithColumn(seed, alias, state).flatMap(rebuild))
  stmts.push(...generateBranchIndexes(seed, branch, new Set(state.tables.get(tableName(seed)))))
  return stmts
}


/**
 * Returns `SELECT COUNT(*)` statements counting rows whose current value would be silently altered
 * (zeroed or truncated) by the `CAST` in {@link generateRetypeColumn}. Empty when the target type
 * is lossless for any input (`TEXT`).
 *
 * A text value is convertible only if it is a complete JSON number; `CAST` alone accepts trailing garbage.
 *
 * @param seed The seed definition.
 * @param branch The target branch definition (carrying the new type).
 * @param state What the database holds for the seed.
 * @throws {Error} If called on a multi-relation branch.
 * @returns An array of SQL statements, each yielding a single `count` column.
 */
export function generateRetypeIncompatibleCount(seed: Seed, branch: Branch, state: SeedPhysicalState): string[] {
  if (isMultiRelation(branch)) {
    throw new Error(`Branch "${branch.alias}" is a multi-relation and has no column to retype`)
  }
  const sqlType = sqlTypeOf(branch)
  if (sqlType === 'TEXT') return []

  const col = branch.alias
  const jsonNumber = (types: string): string =>
    `(typeof(${col}) = 'text' AND CASE WHEN json_valid(${col}) THEN json_type(${col}) IN (${types}) ELSE 0 END)`
  const convertible = sqlType === 'REAL'
    ? `typeof(${col}) IN ('integer', 'real') OR ${jsonNumber("'integer', 'real'")}`
    : `typeof(${col}) = 'integer' OR (typeof(${col}) = 'real' AND ${col} = CAST(${col} AS INTEGER)) OR ${jsonNumber("'integer'")}`

  const count = (table: string): string =>
    `SELECT COUNT(*) AS count FROM ${table} WHERE ${col} IS NOT NULL AND NOT (${convertible});`

  return tablesWithColumn(seed, col, state).map(count)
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
  const slug = seed.slug
  return [
    `ALTER TABLE ${table} ADD COLUMN deleted_at INTEGER;`,
    `CREATE INDEX IF NOT EXISTS idx_${slug}_deleted_at ON ${table}(deleted_at);`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_${slug}_slug_active ON ${table}(slug) WHERE deleted_at IS NULL;`,
  ]
}
