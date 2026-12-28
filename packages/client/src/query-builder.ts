// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { BeechFilterOperator, ListQuery, FluentQuery, FieldFilter, RequestOptions, ListOptions, BeechResult, BeechListResult, RelationSubquery, WhereArgument, RowField, IncludableRelation } from './types.js'
import { notFoundProblem } from './result.js'

const OPERATORS = new Set<BeechFilterOperator>([
  'eq','neq','gt','gte','lt','lte','contains','not_contains','starts_with',
  'ends_with','is_empty','is_not_empty','in','not_in','has_tag','has_any_tag','has_all_tags',
])

/** Largest page the Public API returns. */
const MAX_PAGE_SIZE = 100

export type QueryExecutor<TRow> = {
  first(query: ListQuery<TRow>, options?: RequestOptions): Promise<BeechResult<TRow | null>>
  list(query: ListQuery<TRow>, options?: RequestOptions): Promise<BeechListResult<TRow>>
}

function areFilterValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!areFilterValuesEqual(a[i], b[i])) return false
    }
    return true
  }
  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false
  for (const key of aKeys) {
    if (!Object.hasOwn(b, key) || !areFilterValuesEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) {
      return false
    }
  }
  return true
}

function toOperatorRecord(filter: FieldFilter): Record<string, unknown> {
  if (filter !== null && typeof filter === 'object' && !Array.isArray(filter)) {
    return { ...filter }
  }
  return { eq: filter }
}

function mergeFieldFilter(existing: FieldFilter, incoming: FieldFilter, field: string): FieldFilter {
  const existingIsRecord = existing !== null && typeof existing === 'object' && !Array.isArray(existing)
  const incomingIsRecord = incoming !== null && typeof incoming === 'object' && !Array.isArray(incoming)

  if (!existingIsRecord && !incomingIsRecord) {
    if (areFilterValuesEqual(existing, incoming)) {
      return existing
    }
    throw new Error(`Conflicting filter operator 'eq' on field '${field}' with different values`)
  }

  const merged = toOperatorRecord(existing)
  const incomingRecord = toOperatorRecord(incoming)

  for (const [op, value] of Object.entries(incomingRecord)) {
    if (Object.hasOwn(merged, op)) {
      if (!areFilterValuesEqual(merged[op], value)) {
        throw new Error(`Conflicting filter operator '${op}' on field '${field}' with different values`)
      }
    } else {
      merged[op] = value
    }
  }

  return merged as FieldFilter
}

export class FluentQueryBuilder<TRow> implements FluentQuery<TRow> {
  private query: ListQuery<TRow> = {}

  constructor(private executor: QueryExecutor<TRow>) {}

  /**
   * Merges field filters per operator; throws `Error` synchronously if two calls conflict on the same field/operator.
   */
  where<TFilter extends Record<string, FieldFilter>>(filter: WhereArgument<TRow, TFilter>): this {
    const current: Record<string, FieldFilter> = { ...(this.query.filter ?? {}) }
    for (const [field, incoming] of Object.entries(filter as Record<string, FieldFilter>)) {
      if (Object.hasOwn(current, field) && current[field] !== undefined) {
        current[field] = mergeFieldFilter(current[field], incoming, field)
      } else {
        current[field] = incoming
      }
    }
    this.query.filter = current as ListQuery<TRow>['filter']
    return this
  }

  include(relations: IncludableRelation<TRow>[]): this {
    this.query.include = relations
    return this
  }

  select(fields: RowField<TRow>[]): this {
    this.query.fields = fields
    return this
  }

  whereRelation(alias: RowField<TRow>, subquery: RelationSubquery): this {
    this.query.relationFilters = { ...this.query.relationFilters, [alias]: subquery }
    return this
  }

  logic(operator: 'AND' | 'OR'): this {
    this.query.logic = operator
    return this
  }

  // The wire contract carries a single orderBy/orderDir pair, so a second call replaces
  // the first rather than accumulating a sort list the server would discard.
  orderBy(field: RowField<TRow>, direction: 'asc' | 'desc' = 'desc'): this {
    this.query.sort = { [field]: direction } as ListQuery<TRow>['sort']
    return this
  }

  search(term: string): this {
    this.query.search = term
    return this
  }

  limit(count: number): this {
    this.query.limit = count
    return this
  }

  page(number: number): this {
    this.query.page = number
    return this
  }

  latest(count: number): this {
    this.query.latest = count
    return this
  }

  lang(code: string): this {
    this.query.lang = code
    return this
  }

  first(options?: RequestOptions): Promise<BeechResult<TRow | null>> {
    return this.executor.first(this.query, options)
  }

  async firstOrError(options?: RequestOptions): Promise<BeechResult<TRow>> {
    const res = await this.executor.first(this.query, options)
    if (res.error) return res
    if (res.data === null) return { data: null, error: notFoundProblem(), headers: res.headers }
    return { data: res.data, error: null, headers: res.headers }
  }

  list(options?: ListOptions): Promise<BeechListResult<TRow>> {
    return this.executor.list(this.query, options)
  }

  async listAll(options?: ListOptions): Promise<BeechListResult<TRow>> {
    // The server ignores pagination in latest mode, so asking for a next page would repeat the same rows.
    if (this.query.latest !== undefined) return this.executor.list(this.query, options)

    const query = { ...this.query }
    const rows: TRow[] = []

    for (let page = 1; ; page++) {
      const res = await this.executor.list({ ...query, page, limit: MAX_PAGE_SIZE }, options)
      if (res.error) return res
      rows.push(...res.data)
      if (res.data.length === 0 || rows.length >= res.meta.total) {
        const { total, seed } = res.meta
        return { data: rows, meta: { total, returned: rows.length, seed }, error: null, headers: res.headers }
      }
    }
  }

  build(): URLSearchParams {
    return buildSearchParams(this.query as ListQuery<Record<string, unknown>>)
  }
}

type WireCondition = { field: string; op: BeechFilterOperator; value?: unknown }

function toWireConditions(filter: Record<string, FieldFilter>): WireCondition[] {
  const where: WireCondition[] = []
  for (const [field, raw] of Object.entries(filter)) {
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [op, value] of Object.entries(raw)) {
        if (!OPERATORS.has(op as BeechFilterOperator)) {
          throw new TypeError(`Invalid filter operator '${op}' on field '${field}'`)
        }
        where.push({ field, op: op as BeechFilterOperator, value })
      }
    } else {
      where.push({ field, op: 'eq', value: raw })
    }
  }
  return where
}

/**
 * `{ status:'published', price:{ gt:10 } } → { where:[{field,op,value}], logic }`.
 * Throws `TypeError` synchronously when a filter contains an unknown operator.
 */
export function buildSearchParams(query: ListQuery<Record<string, unknown>> = {}): URLSearchParams {
  const params = new URLSearchParams()

  const where: WireCondition[] = query.filter ? toWireConditions(query.filter) : []

  for (const [alias, subquery] of Object.entries(query.relationFilters ?? {})) {
    where.push({
      field: alias,
      op: 'in',
      value: { logic: subquery.logic ?? 'AND', where: toWireConditions(subquery.where) },
    })
  }

  if (where.length) {
    params.set('filter', JSON.stringify({ logic: query.logic ?? 'AND', where }))
  }

  if (query.sort) {
    const [col, dir] = Object.entries(query.sort)[0] ?? []
    if (col) { params.set('orderBy', col); params.set('orderDir', dir ?? 'desc') }
  }
  if (query.search) params.set('search', query.search)
  if (query.fields?.length) params.set('fields', query.fields.join(','))
  if (query.include?.length) params.set('include', query.include.join(','))
  if (typeof query.latest === 'number') params.set('latest', String(query.latest))
  if (typeof query.page === 'number') params.set('page', String(query.page))
  if (typeof query.limit === 'number') params.set('limit', String(Math.min(query.limit, MAX_PAGE_SIZE)))
  if (query.lang) params.set('lang', query.lang)

  return params
}
