// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { BeechListResult, BeechProblem, BeechResult, Listable, Single } from './types.js'

/** Built by the client, not by the server: `.firstOrError()` raises it when a list comes back empty. */
export function notFoundProblem(): BeechProblem {
  return { type: 'not_found', title: 'Not Found', status: 404, detail: 'No result' }
}

/** Unwraps the `{ data, meta }` body of a list response so the rows sit at `result.data`. */
export function toListResult<TRow>(res: BeechResult<Listable<TRow>>): BeechListResult<TRow> {
  if (res.error) return { data: null, meta: null, error: res.error, headers: res.headers }
  return { data: res.data.data, meta: res.data.meta, error: null, headers: res.headers }
}

/** First row of a list response, or `null` when the list is empty: an empty match is not an error. */
export function toFirstResult<TRow>(res: BeechResult<Listable<TRow>>): BeechResult<TRow | null> {
  if (res.error) return { data: null, error: res.error, headers: res.headers }
  return { data: res.data.data[0] ?? null, error: null, headers: res.headers }
}

/**
 * Unwraps the body of a create or update response so the row sits at `result.data`.
 * A body without a `data` field is returned as is.
 */
export function toRowResult<TRow>(res: BeechResult<Single<TRow>>): BeechResult<TRow> {
  if (res.error) return { data: null, error: res.error, headers: res.headers }
  const body = res.data as unknown as Record<string, unknown>
  const row = body.data !== undefined ? (body.data as TRow) : (body as unknown as TRow)
  return { data: row, error: null, headers: res.headers }
}
