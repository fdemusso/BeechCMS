// SPDX-License-Identifier: MIT
import type {
  Seed,
  Branch,
  BranchType,
  FilterGroup,
  FilterType,
  FilterCondition,
  SelectOptions,
  SelectLocale,
  ParameterizedQuery,
} from '../types.js';
import { tableName, ftsTableName, isValidColumn, isMultiRelation, SYSTEM_COLUMNS } from '../ddl/ddl.js'
import { resolveSearchSupport } from './search-support.js';
import { resolveClassification } from '../privacy/policies.js';
import { isLocaleCode, isLocalizedBranch } from '../localization/localization.js';
import { activeCondition } from './active-clause.js';
import { isSingleChoiceTags, tagOptionValues } from '../seeds/tag-options.js';
import { normalizeTagValue } from '../seeds/tag-value.js';
import { VALUE_LIST_SQL, valueListParam } from './value-list.js';

/** SQLite GLOB twins of `LOCALE_CODE_RE` (`it`, `ast`, `pt-BR`, `es-419`, …). Keep both in sync. */
const LOCALE_KEY_GLOBS = [
  '[a-z][a-z]',
  '[a-z][a-z][a-z]',
  '[a-z][a-z]-[A-Z][A-Z]',
  '[a-z][a-z][a-z]-[A-Z][A-Z]',
  '[a-z][a-z]-[0-9][0-9][0-9]',
  '[a-z][a-z][a-z]-[0-9][0-9][0-9]',
]

/** A locale code checked for inlining into SQL. The grammar check IS the injection guard — never skip it. */
function inlineLocale(code: string): string {
  if (!isLocaleCode(code)) throw new TypeError(`Invalid locale code '${code}'`)
  return code
}

/**
 * SQL twin of `resolveLocalizedValue`: the value of a localized column in `locale.code`. Self-contained
 * (no bindings), because `buildFilterCondition` may interpolate a column more than once per clause.
 * The nested CASE is deliberate: SQLite does not guarantee AND short-circuits, and `json_type` /
 * `json_each` raise on malformed JSON (a legacy plain-text value).
 * Dictionary detection mirrors `isStoredLocaleDictionary`: a non-empty object whose keys all match the
 * locale grammar, and — for `json` only — at least one registered locale key.
 */
function localizedColumnSql(column: string, branch: Branch, locale: SelectLocale): string {
  const keyIsLocale = LOCALE_KEY_GLOBS.map((glob) => `key GLOB '${glob}'`).join(' OR ')
  const conditions = [
    `json_type(${column}) = 'object'`,
    `EXISTS (SELECT 1 FROM json_each(${column}))`,
    `NOT EXISTS (SELECT 1 FROM json_each(${column}) WHERE NOT (${keyIsLocale}))`,
  ]
  if (branch.type === 'json') {
    const registered = locale.config.locales.map((code) => `'${inlineLocale(code)}'`).join(', ')
    conditions.push(`EXISTS (SELECT 1 FROM json_each(${column}) WHERE key IN (${registered}))`)
  }
  const path = (code: string) => `'$."${inlineLocale(code)}"'`
  const resolved = `COALESCE(` +
    `NULLIF(json_extract(${column}, ${path(locale.code)}), ''), ` +
    `NULLIF(json_extract(${column}, ${path(locale.config.defaultLocale)}), ''), ` +
    `(SELECT value FROM json_each(${column}) WHERE value IS NOT NULL AND value != '' LIMIT 1))`
  return `(CASE WHEN json_valid(${column}) THEN ` +
    `(CASE WHEN ${conditions.join(' AND ')} THEN ${resolved} ELSE ${column} END) ` +
    `ELSE ${column} END)`
}

/**
 * The SQL reference for `alias` in WHERE / ORDER BY: table-qualified system column, localized expression
 * when `locale` is set, bare alias otherwise (unchanged pre-localization behaviour).
 */
export function columnSql(seed: Seed, table: string, alias: string, locale?: SelectLocale): string {
  if (SYSTEM_COLUMNS.has(alias)) return `${table}.${alias}`
  const branch = seed.branches.find((b) => b.alias === alias)
  if (locale && branch && isLocalizedBranch(branch)) {
    return localizedColumnSql(`${table}.${alias}`, branch, locale)
  }
  return alias
}

/**
 * The conditions of one plain column, ANDed, for reads that are not `buildSelectQuery` (the widgets).
 * Nothing is skipped: a condition that cannot be compiled throws. `contains` on text matches `%`, `_`
 * and `\` literally, unlike in the content lists.
 */
export function buildColumnCondition(
  seed: Seed,
  table: string,
  filter: FilterGroup,
  bindings: (string | number | boolean | null)[],
  locale?: SelectLocale,
): string {
  if (!isValidColumn(seed, filter.column)) throw new TypeError(`Invalid filter: unknown column '${filter.column}'`)
  const column = columnSql(seed, table, filter.column, locale)

  const clauses = filter.conditions.map((condition) => {
    if (filter.type === 'text' && condition.op === 'contains' && typeof condition.value === 'string') {
      bindings.push(`%${condition.value.replace(/[\\%_]/g, '\\$&')}%`)
      return `${column} LIKE ? ESCAPE '\\'`
    }
    const clause = buildFilterCondition(column, filter.type, condition, bindings)
    if (clause === null) throw new TypeError(`Invalid filter: '${condition.op}' on '${filter.column}'`)
    return clause
  })
  if (clauses.length === 0) throw new TypeError(`Invalid filter: no condition on '${filter.column}'`)
  return clauses.length > 1 ? `(${clauses.join(' AND ')})` : clauses[0]
}

/** Whether the list can be ordered by `column`: a multi-relation has none, and several tags have no order. */
function isSortableColumn(seed: Seed, column: string): boolean {
  if (!isValidColumn(seed, column) || isMultipleChoiceTagsColumn(seed, column)) return false
  return !seed.branches.some(branch => branch.alias === column && isMultiRelation(branch))
}

/** A multiple-choice `tags` column has no meaningful order, so `orderBy` on it is ignored. */
function isMultipleChoiceTagsColumn(seed: Seed, alias: string): boolean {
  const branch = seed.branches.find((b) => b.alias === alias)
  return branch?.type === 'tags' && !isSingleChoiceTags(branch)
}

/**
 * ORDER BY clause for a single-choice tags column: empty values (`NULL`, `[]`) always last, then the option
 * position (a value outside the options ranks after every option) or, without options, the value alphabetically.
 * The option values are one JSON parameter, whose element index is the position. `col` is read inside a
 * subquery over `json_each`, so it must be qualified: a field may be called `key` or `value`.
 */
function tagsOrderClause(
  col: string,
  branch: Branch,
  dir: 'ASC' | 'DESC',
  bindings: (string | number | boolean | null)[],
): string {
  const head = `(CASE WHEN json_valid(${col}) THEN json_extract(${col}, '$[0]') END)`
  const options = tagOptionValues(branch)
  let rank = head
  if (options.length > 0) {
    rank = `COALESCE((SELECT choice.key FROM json_each(?) AS choice WHERE choice.value = ${head}), ${options.length})`
    bindings.push(valueListParam(options))
  }
  return ` ORDER BY (${head} IS NULL) ASC, ${rank} ${dir}`
}

/**
 * Builds a parameterized SQL SELECT query and bindings for a given Seed based on search, filtering, status, and ordering options.
 * 
 * If `options.isCount` is set to `true`, it generates a counting query (`COUNT(*) as total`) rather than returning database rows.
 * In count mode, column projections (`fields`), ordering (`orderBy` / `kanbanOrder`), and pagination (`LIMIT` / `OFFSET`) clauses and
 * bindings are omitted, while join and filtering clauses are preserved.
 *
 * @param seed The seed definition.
 * @param options Query configuration options.
 * @returns The SQL query string and bindings.
 * @example
 * ```ts
 * const { sql, bindings } = buildSelectQuery(postSeed, {
 *   status: 'published',
 *   filters: [{ column: 'title', type: 'text', conditions: [{ op: 'contains', value: 'cms' }] }],
 *   orderBy: { column: 'created_at', dir: 'DESC' },
 *   pagination: { limit: 20, offset: 0 },
 * })
 * ```
 */
export function buildSelectQuery(seed: Seed, options: SelectOptions = {}): ParameterizedQuery {
  const table = tableName(seed)
  const { filters = [], orderBy, pagination, status, search, fields } = options
  const bindings: (string | number | boolean | null)[] = []
  const whereClauses: string[] = []
  let joinClause = ''

  let kanbanOrderClause = ''
  if (options.kanbanOrder) {
    joinClause = `LEFT JOIN kanban_positions kp` +
      ` ON kp.seed_slug = ? AND kp.entry_id = ${table}.id AND kp.axis_branch_id = ?`
    bindings.push(options.kanbanOrder.seedSlug, options.kanbanOrder.axisBranchId)
    kanbanOrderClause = ` ORDER BY (kp.position IS NULL) ASC, kp.position ASC, ${table}.id ASC`
  }

  const searchSupport = search ? resolveSearchSupport(seed, options.resolveSeed) : null
  if (search && searchSupport?.mode === 'fts') {
    const ftsTable = ftsTableName(seed)
    joinClause += (joinClause ? ' ' : '') + `INNER JOIN ${ftsTable} ON ${ftsTable}.entry_id = ${table}.id`
    whereClauses.push(`${ftsTable} MATCH ?`)
    bindings.push(`"${search.replace(/"/g, '""')}"*`)
  } else if (search && searchSupport?.mode === 'relation') {
    const { branch, target, targetBranch } = searchSupport
    const targetTable = tableName(target)
    const targetActive = activeCondition(target, 'active', targetTable)
    whereClauses.push(
      `${table}.${branch.alias} IN (SELECT ${targetTable}.id FROM ${targetTable}` +
      ` WHERE ${targetTable}.${targetBranch.alias} LIKE ? ESCAPE '\\'${targetActive ? ` AND ${targetActive}` : ''})`,
    )
    bindings.push(`%${search.replace(/[\\%_]/g, '\\$&')}%`)
  }

  if (status !== undefined && status !== null) {
    whereClauses.push(`${table}.status = ?`)
    bindings.push(status)
  }

  // Soft delete: 'active' is the default, so a caller that forgets the option can never
  // observe a trashed row — including the Public API, relation expansion and subqueries,
  // which all reach SQL only through repository.findMany.
  const trashed = options.trashed ?? 'active'
  const cond = activeCondition(seed, trashed, table)
  if (cond) {
    whereClauses.push(cond)
  }

  const groupClauses: string[] = []
  for (const group of filters) {
    if (!isValidColumn(seed, group.column)) continue

    const branch = seed.branches.find(b => b.alias === group.column)
    const isEncrypted = branch ? resolveClassification(branch).storage === 'encrypt' : false

    const col = columnSql(seed, table, group.column, options.locale)

    const condClauses: string[] = []
    for (const cond of group.conditions) {
      if (isEncrypted) {
        const { op } = cond
        if (op === 'eq' || op === 'neq' || op === 'in' || op === 'not_in') {
          const targetCol = `${table}.${group.column}_bidx`
          // A blind index is a hex digest, whatever type the field has: normalizing it as a number,
          // date or boolean would drop the condition or compare the wrong value.
          const clause = buildFilterCondition(targetCol, 'text', cond, bindings)
          if (clause) condClauses.push(clause)
        } else if (op === 'is_empty' || op === 'is_not_empty') {
          const clause = buildFilterCondition(col, group.type, cond, bindings)
          if (clause) condClauses.push(clause)
        } else {
          throw new TypeError(`Invalid filter: operator '${op}' is not supported for encrypted field '${group.column}'`)
        }
      } else {
        const clause = buildFilterCondition(col, group.type, cond, bindings)
        if (clause) condClauses.push(clause)
      }
    }
    if (condClauses.length > 0) {
      groupClauses.push(condClauses.length > 1 ? `(${condClauses.join(' AND ')})` : condClauses[0])
    }
  }
  if (groupClauses.length > 0) {
    const joiner = options.filterLogic === 'OR' ? ' OR ' : ' AND '
    whereClauses.push(groupClauses.length > 1 ? `(${groupClauses.join(joiner)})` : groupClauses[0])
  }

  let selectCols = options.isCount ? 'COUNT(*) as total' : `${table}.*`
  if (!options.isCount && fields && fields.length > 0) {
    const valid = fields.filter(f => isValidColumn(seed, f))
    if (valid.length > 0) {
      selectCols = valid
        .map(f => (SYSTEM_COLUMNS.has(f) ? `${table}.${f}` : f))
        .join(', ')
    }
  }
  if (!options.isCount && options.kanbanOrder) selectCols += ', kp.position'

  let sql = `SELECT ${selectCols} FROM ${table}`
  if (joinClause) sql += ` ${joinClause}`
  if (whereClauses.length > 0) sql += ` WHERE ${whereClauses.join(' AND ')}`

  if (!options.isCount) {
    if (kanbanOrderClause) {
      sql += kanbanOrderClause
    } else if (orderBy && isSortableColumn(seed, orderBy.column)) {
      const dir = orderBy.dir === 'DESC' ? 'DESC' : 'ASC'
      const col = columnSql(seed, table, orderBy.column, options.locale)
      const orderedBranch = seed.branches.find((b) => b.alias === orderBy.column)
      sql += orderedBranch && isSingleChoiceTags(orderedBranch)
        ? tagsOrderClause(col === orderBy.column ? `${table}.${col}` : col, orderedBranch, dir, bindings)
        : ` ORDER BY ${col} ${dir}`
      // Unique final key: tied sort values would otherwise page in an undefined order.
      sql += `, ${table}.id ${dir}`
    } else {
      sql += ` ORDER BY ${table}.created_at DESC, ${table}.id DESC`
    }

    if (pagination) {
      sql += ` LIMIT ? OFFSET ?`
      bindings.push(pagination.limit, pagination.offset)
    }
  }

  return { sql, bindings }
}


/**
 * Lists the filter groups `buildSelectQuery` would silently leave out of the WHERE clause: an unknown
 * column, or a condition whose value cannot be bound for the field type (empty or unparsable
 * number/date, `in`/`not_in` value that is not an array). An empty `in` is not listed:
 * it compiles to constant false and still constrains the read. A caller that needs the filter to constrain the read
 * (e.g. automations resolving placeholders at run time) uses this to refuse the query instead of
 * running it unconstrained.
 *
 * @param seed The seed the filters apply to.
 * @param filters The filter groups to check.
 * @returns The groups that would be dropped, in input order.
 */
export function findUnappliedFilters(seed: Seed, filters: FilterGroup[]): FilterGroup[] {
  return filters.filter((group) =>
    !isValidColumn(seed, group.column)
    || group.conditions.some((cond) => buildFilterCondition('col', group.type, cond, []) === null),
  )
}


/**
 * Normalizes user-provided filter values to a format appropriate for SQL execution.
 * 
 * @param type The type of the filter.
 * @param value The value to normalize.
 * @returns The normalized value, or null.
 */
function normalizeFilterValue(
  type: FilterType,
  value: unknown
): string | number | boolean | null {
  if (value === null || value === undefined) return null

  if (type === 'date') {
    if (typeof value === 'number') return value
    if (typeof value === 'string' && value.trim() !== '') {
      const d = new Date(value)
      return Number.isNaN(d.getTime()) ? null : Math.floor(d.getTime() / 1000)
    }
    return null
  }

  if (type === 'boolean') {
    return value ? 1 : 0
  }

  if (type === 'number') {
    if (typeof value === 'number') return value
    if (typeof value === 'string' && value.trim() !== '') {
      const n = Number(value)
      return Number.isNaN(n) ? null : n
    }
    return null
  }

  return value as string | number | boolean | null
}


/** On a `tags` column, equality-like operators test membership; `negated` ones are the complement. */
const TAGS_MEMBERSHIP_OPS: Record<string, { op: 'has_tag' | 'has_any_tag'; negated: boolean }> = {
  eq: { op: 'has_tag', negated: false },
  contains: { op: 'has_tag', negated: false },
  in: { op: 'has_any_tag', negated: false },
  neq: { op: 'has_tag', negated: true },
  not_contains: { op: 'has_tag', negated: true },
  not_in: { op: 'has_any_tag', negated: true },
}

function buildTagsMembershipCondition(
  col: string,
  op: string,
  value: FilterCondition['value'],
  bindings: (string | number | boolean | null)[]
): string | null {
  const { op: membershipOp, negated } = TAGS_MEMBERSHIP_OPS[op]
  const isSetOp = membershipOp === 'has_any_tag'

  let tags: string[]
  if (isSetOp) {
    if (!Array.isArray(value)) return null
    tags = value.filter((v) => typeof v === 'string' || typeof v === 'number').map(String)
    // Same rule as in/not_in: an empty set matches nothing, its negation adds no clause.
    if (tags.length === 0) return negated ? null : '0'
  } else {
    if (typeof value !== 'string' && typeof value !== 'number') return null
    tags = [String(value)]
  }

  const condition = buildFilterCondition(col, 'tags', { op: membershipOp, value: isSetOp ? tags : tags[0] }, bindings)
  return negated && condition ? `NOT (${condition})` : condition
}

/**
 * Translates a filter condition into its SQL clause and adds parameters to the bindings list.
 * 
 * @param col The column name in the table.
 * @param type The type of the filter.
 * @param cond The condition containing the operator and value.
 * @param bindings The array of bindings where parameterized values are appended.
 * @returns The SQL condition fragment, or null if invalid.
 */
function buildFilterCondition(
  col: string,
  type: FilterType,
  cond: FilterCondition,
  bindings: (string | number | boolean | null)[]
): string | null {
  const { op, value } = cond

  if (op === 'is_empty' || op === 'is_not_empty') {
    const isEmpty = op === 'is_empty'
    if (type === 'text') {
      return isEmpty ? `(${col} IS NULL OR ${col} = '')` : `(${col} IS NOT NULL AND ${col} != '')`
    }
    if (type === 'tags' || type === 'json' || type === 'repeater') {
      return isEmpty
        ? `(${col} IS NULL OR ${col} = '[]' OR ${col} = '{}')`
        : `(${col} IS NOT NULL AND ${col} != '[]' AND ${col} != '{}')`
    }
    return isEmpty ? `${col} IS NULL` : `${col} IS NOT NULL`
  }
  
  if (type === 'tags' && Object.hasOwn(TAGS_MEMBERSHIP_OPS, op)) {
    return buildTagsMembershipCondition(col, op, value, bindings)
  }

  if (op === 'in' || op === 'not_in') {
    if (!Array.isArray(value)) return null
    const normalizedValues = value
      .map((v) => normalizeFilterValue(type, v))
      // JSON has no infinity: it would reach the list as NULL, and `NOT IN` over a NULL matches nothing.
      .filter((v) => v !== null && (typeof v !== 'number' || Number.isFinite(v)))

    // Membership in an empty set is false, not "no constraint"; dropping it would widen the result set.
    // `not_in` over an empty set is vacuously true, so it adds no clause.
    if (normalizedValues.length === 0) return op === 'in' ? '0' : null
    
    bindings.push(valueListParam(normalizedValues as (string | number | boolean)[]))
    return `${col} ${op === 'in' ? 'IN' : 'NOT IN'} ${VALUE_LIST_SQL}`
  }

  if (op === 'has_tag' || op === 'has_any_tag' || op === 'has_all_tags') {
    if (type !== 'tags' && type !== 'json') return null
    const requested = [...new Set((op === 'has_tag' ? [value] : Array.isArray(value) ? value : [value]).map(t => String(t)))]

    if (requested.length === 0) return null

    // A stored `tags` value is always normalized, so the needle is too. One that cannot be normalized
    // (blank, too long, ill-formed) matches nothing, and `has_all_tags` over it can never be satisfied.
    let tags = requested
    if (type === 'tags') {
      const normalized = requested.flatMap((t) => {
        const result = normalizeTagValue(t)
        return result.ok && result.value.length > 0 ? [result.value] : []
      })
      if (normalized.length === 0 || (op === 'has_all_tags' && normalized.length < requested.length)) return '0'
      tags = [...new Set(normalized)]
    }

    // json_each on array → value is the element; on object → key is the property name.
    // Tags stored as ["photo"] (array) or {"photo":"#3b82f6"} (object) must both match.
    const tagRef = `CASE json_type(${col}) WHEN 'array' THEN value ELSE key END`

    bindings.push(valueListParam(tags))
    const matches = `FROM json_each(${col}) WHERE ${tagRef} IN ${VALUE_LIST_SQL}`
    // `tags` holds no duplicates, so an entry has them all when it matches as many distinct ones.
    return op === 'has_all_tags'
      ? `(SELECT COUNT(DISTINCT ${tagRef}) ${matches}) = ${tags.length}`
      : `EXISTS (SELECT 1 ${matches})`
  }

  const normalized = normalizeFilterValue(type, value)
  if (normalized === null) return null

  if (op === 'eq' || op === 'neq') {
    const sqlOp = op === 'eq' ? '=' : '!='
    bindings.push(normalized as string | number)
    return `${col} ${sqlOp} ?`
  }

  if (op === 'contains' || op === 'not_contains' || op === 'starts_with' || op === 'ends_with') {
    const sqlOp = op === 'not_contains' ? 'NOT LIKE' : 'LIKE'
    let pattern = String(value)
    if (op === 'contains' || op === 'not_contains') pattern = `%${pattern}%`
    else if (op === 'starts_with') pattern = `${pattern}%`
    else if (op === 'ends_with') pattern = `%${pattern}`
    
    bindings.push(pattern)
    return `${col} ${sqlOp} ?`
  }

  const mathOps: Record<string, string> = { gt: '>', gte: '>=', lt: '<', lte: '<=' }
  if (mathOps[op]) {
    bindings.push(normalized as number)
    return `${col} ${mathOps[op]} ?`
  }

  return null
}
