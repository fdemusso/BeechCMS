// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

export type BeechFilterOperator =
  | 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte'
  | 'contains' | 'not_contains' | 'starts_with' | 'ends_with'
  | 'is_empty' | 'is_not_empty' | 'in' | 'not_in'
  | 'has_tag' | 'has_any_tag' | 'has_all_tags'

/** Options shared by the browser and the server client. */
export interface BeechClientBaseConfig {
  baseUrl: string
  fetch?: typeof fetch
  headers?: Record<string, string> | Headers
  /**
   * `SCHEMA_FINGERPRINT` exported by `beech types generate`. When set, a response whose `X-Schema-Revision`
   * differs returns a 409 `schema_drift` problem instead of data typed against a stale schema.
   */
  schemaFingerprint?: string
}

/** Browser client: read-only, authenticated with the publishable key (`beech_pk_…`). */
export interface BeechBrowserClientConfig extends BeechClientBaseConfig {
  publishableKey: string
}

/** Server client: reads and writes with one instance, authenticated with the secret key (`beech_sk_…`). Never ship it to a browser. */
export interface BeechServerClientConfig extends BeechClientBaseConfig {
  secretKey: string
}

/** Mirrors the DOM `RequestCache` union without depending on the `dom` lib. */
export type FetchCacheMode =
  | 'default' | 'no-store' | 'reload' | 'no-cache' | 'force-cache' | 'only-if-cached'

export interface RequestOptions {
  headers?: Record<string, string> | Headers
  signal?: AbortSignal | null
  cache?: FetchCacheMode
  next?: {
    revalidate?: number | false
    tags?: string[]
  }
  [key: string]: unknown
}

/**
 * `list()` options. `validate` was removed: it never validated the response, and the `RequestOptions` index
 * signature would accept it silently, so it is typed `never` to make passing it a compile error.
 */
export type ListOptions = RequestOptions & { validate?: never }

/** RFC 9457 Problem Details as returned by the Public API. */
export interface BeechProblem {
  type: string
  title: string
  status: number
  detail: string
  instance?: string
  errors?: { field: string; expected: string; received: string; message: string }[]
}

/**
 * Discriminated result returned by `first()`, `firstOrError()`, `create()` and `update()`: the value is at
 * `result.data`, errors at `result.error`. `list()` returns `BeechListResult`.
 *
 * Network failures, HTTP errors (4xx/5xx), server validation errors, and schema drift resolve to
 * `{ data: null, error: BeechProblem }` without throwing.
 *
 * Client-side programmer misuse fails fast instead of returning a `BeechResult`:
 * - Invalid client config (`createBeechBrowserClient` / `createBeechServerClient`) throws synchronously.
 * - Conflicting `.where()` operators on the same field throw `Error` synchronously.
 * - Unknown filter operators throw `TypeError` at serialization time (`buildSearchParams()` / `.build()`
 *   synchronously, or reject `.list()` / `.first()` before any HTTP request is sent).
 */
export type BeechResult<T> =
  | { data: T; error: null; headers?: Headers }
  | { data: null; error: BeechProblem; headers?: Headers }

/**
 * Discriminated result returned by `list()`: the rows are at `result.data` and the pagination metadata at
 * `result.meta`. Both are `null` when `result.error` is set.
 */
export type BeechListResult<TRow> =
  | { data: TRow[]; meta: ListMeta; error: null; headers?: Headers }
  | { data: null; meta: null; error: BeechProblem; headers?: Headers }

/** Wire body of a list response from the Public API. The client unwraps it: it is not what `list()` returns. */
export type Listable<TRow> = { data: TRow[]; meta: ListMeta }
/** Wire body of a create or update response from the Public API. The client unwraps it: it is not what `create()` returns. */
export type Single<TRow>   = { data: TRow;   meta: { seed: string } }

/** Ergonomic per-field comparator object → compiled to {field,op,value} server-side. */
export type FieldFilter =
  | string | number | boolean | null
  | Partial<Record<BeechFilterOperator, unknown>>

/** Columns every seed has: filterable even when a hand-written row type omits them. */
export type SystemField = 'id' | 'slug' | 'status' | 'created_at' | 'updated_at'

/** Properties `beech types generate` adds to a row only to carry types: they are not stored fields. */
type TypeOnlyKey = '_includes' | '_input'

/** Keys of the row that are stored fields. */
export type RowField<TRow> = Exclude<Extract<keyof TRow, string>, TypeOnlyKey>

/**
 * Relation names `.include()` accepts: those listed by a generated row type. Any name when the row is untyped
 * or hand-written.
 */
export type IncludableRelation<TRow> = string extends keyof TRow
  ? string
  : '_includes' extends keyof TRow
    ? Extract<keyof NonNullable<TRow['_includes' & keyof TRow]>, string>
    : string

/** What `create()` takes: the create input of a generated row type, else any part of the row. */
export type CreateInput<TRow> = string extends keyof TRow
  ? Partial<TRow>
  : '_input' extends keyof TRow
    ? NonNullable<TRow['_input' & keyof TRow]> extends { create: infer TCreate } ? TCreate : Partial<TRow>
    : Partial<TRow>

/** What `update()` takes: the update input of a generated row type, else any part of the row. */
export type UpdateInput<TRow> = string extends keyof TRow
  ? Partial<TRow>
  : '_input' extends keyof TRow
    ? NonNullable<TRow['_input' & keyof TRow]> extends { update: infer TUpdate } ? TUpdate : Partial<TRow>
    : Partial<TRow>

/**
 * Field names `.where()` accepts: the keys of the row type plus the system columns. Any name when the row is
 * `unknown`, which is what a client created without a registry type returns.
 */
export type FilterableField<TRow> = unknown extends TRow ? string : RowField<TRow> | SystemField

/** The `.where()` argument typed by the row: one comparator for each known field. */
export type WhereFilter<TRow> = { [K in FilterableField<TRow>]?: FieldFilter }

/**
 * What `.where()` takes: the caller's filter, refused when it names a field the row does not have. A filter typed
 * `Record<string, FieldFilter>` passes, since its keys are not known at compile time. `NoInfer` leaves `TFilter`
 * to be inferred from the argument alone. A plain `WhereFilter<TRow>` parameter would also accept `undefined`,
 * which the server drops, widening the result.
 */
export type WhereArgument<TRow, TFilter> = TFilter & NoInfer<
  WhereFilter<TRow>
  & (string extends keyof TFilter ? unknown : Record<Exclude<keyof TFilter, FilterableField<TRow>>, never>)
>

/** Inner query of a relation subquery filter: resolved server-side against the relation's target seed. */
export interface RelationSubquery {
  where: Record<string, FieldFilter>
  logic?: 'AND' | 'OR'
}

export interface ListQuery<TRow> {
  filter?: { [K in RowField<TRow>]?: FieldFilter } & Record<string, FieldFilter>
  logic?: 'AND' | 'OR'
  sort?: Partial<Record<RowField<TRow>, 'asc' | 'desc'>>
  search?: string
  fields?: RowField<TRow>[]
  include?: string[]
  /** Relation alias → subquery. Encoded into the `filter` parameter as a nested `in` value. */
  relationFilters?: Record<string, RelationSubquery>
  page?: number
  limit?: number
  latest?: number
  /** Response language (`?lang`). The API falls back to Accept-Language, then the project default. */
  lang?: string
}

export interface ListMeta {
  total: number
  page?: number
  limit?: number
  returned: number
  seed: string
}

/** Stub for the auto-generated registry types */
export interface SeedRegistryTypes {
  [key: string]: Record<string, unknown>
}

/**
 * Browser Client Content Resource: Strictly Read-Only (no create/update).
 * @deprecated Unused: `BeechBrowserClient.collection()` returns a `FluentQuery`. Removed in the next breaking release.
 */
export interface BrowserContentResource<TRow> {
  list(query?: ListQuery<TRow>, options?: RequestOptions): Promise<BeechResult<Listable<TRow>>>
  get(selector: { id: string } | { slug: string }, options?: RequestOptions): Promise<BeechResult<Single<TRow>>>
}

export interface FluentQuery<TRow> {
  /**
   * Merges field filters per operator across chained calls.
   * Throws `Error` synchronously when two calls pass different values for the same operator on the same field.
   * Unknown filter operators throw `TypeError` at query serialization time (`.build()`, `.list()`, `.first()`).
   */
  where<TFilter extends Record<string, FieldFilter>>(
    filter: WhereArgument<TRow, TFilter>,
  ): this
  include(relations: IncludableRelation<TRow>[]): this
  select(fields: RowField<TRow>[]): this
  /**
   * Filters the collection through a declared relation: keeps entries whose `alias` relation
   * points at any entry of the target seed matching `subquery`. Depth 1; the server refuses a
   * relation that `?include=` could not traverse, and refuses an over-broad subquery with 400.
   */
  whereRelation(alias: RowField<TRow>, subquery: RelationSubquery): this
  /** Combines every `where()`/`whereRelation()` condition with AND (default) or OR. */
  logic(operator: 'AND' | 'OR'): this
  /** Sorts on one column. The Public API honours a single sort key; a later call replaces the earlier one. */
  orderBy(field: RowField<TRow>, direction?: 'asc' | 'desc'): this
  /** Full-text keyword search across the seed's searchable branches. */
  search(term: string): this
  /** Page size. A value above 100 is capped to 100, the Public API maximum: use `listAll()` to read more. */
  limit(count: number): this
  /** 1-based page number. */
  page(number: number): this
  /**
   * Asks for the `count` most recently created entries (at most 100). The server then ignores
   * `orderBy()`, `limit()` and `page()`.
   */
  latest(count: number): this
  /**
   * Requests one language: localized fields come back as plain values in that language, and filters and
   * sort compare in it. An unregistered code falls back to the project default; a malformed one is a 400.
   */
  lang(code: string): this
  /** First matching row, or `data: null` with `error: null` when nothing matches. */
  first(options?: RequestOptions): Promise<BeechResult<TRow | null>>
  /** Like `first()`, but an empty match is a 404 `not_found` problem in `error` (raised by the client, no request fails). */
  firstOrError(options?: RequestOptions): Promise<BeechResult<TRow>>
  list(options?: ListOptions): Promise<BeechListResult<TRow>>
  /**
   * Every matching row, read in pages of 100, one request at a time. Ignores `limit()` and `page()`; after
   * `latest()` it is the same single request as `list()`. A failed page returns its error and no rows.
   * Pages are offsets: an entry created or deleted while reading can be repeated or skipped.
   */
  listAll(options?: ListOptions): Promise<BeechListResult<TRow>>
}

/** Browser Client Interface. */
export interface BeechBrowserClient<TRegistry = SeedRegistryTypes> {
  collection<K extends keyof TRegistry & string>(seed: K): FluentQuery<TRegistry[K]>
}

/**
 * Server Client Content Resource: Content mutation and query operations (create, update, list, get).
 * @deprecated Unused: `BeechServerClient.collection()` returns a `FluentQuery` with `create`/`update`. Removed in the next breaking release.
 */
export interface ServerContentResource<TRow> {
  list(query?: ListQuery<TRow>, options?: RequestOptions): Promise<BeechResult<Listable<TRow>>>
  get(selector: { id: string } | { slug: string }, options?: RequestOptions): Promise<BeechResult<Single<TRow>>>
  create(input: Partial<TRow>, options?: RequestOptions): Promise<BeechResult<Single<TRow>>>
  update(id: string, input: Partial<TRow>, options?: RequestOptions): Promise<BeechResult<Single<TRow>>>
}

/** Server Client Interface. */
export interface BeechServerClient<TRegistry = SeedRegistryTypes> {
  collection<K extends keyof TRegistry & string>(seed: K): FluentQuery<TRegistry[K]> & {
    create(input: CreateInput<TRegistry[K]>, options?: RequestOptions): Promise<BeechResult<TRegistry[K]>>
    update(id: string, input: UpdateInput<TRegistry[K]>, options?: RequestOptions): Promise<BeechResult<TRegistry[K]>>
  }
}
