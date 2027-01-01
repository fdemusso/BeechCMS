// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Listable, ListQuery, RequestOptions } from './types.js'
import { buildSearchParams, type QueryExecutor } from './query-builder.js'
import { request, verifySchemaFingerprint, type HttpConfig } from './http.js'
import { toFirstResult, toListResult } from './result.js'

/** The reads of one collection, the same for the browser and the server client. */
export function createReadExecutor<TRow>(httpConfig: HttpConfig, seed: string): QueryExecutor<TRow> {
  const fetchPage = async (query: ListQuery<TRow>, options?: RequestOptions) => {
    const res = await request<Listable<TRow>>(httpConfig, 'GET', `/${encodeURIComponent(seed)}`, {
      params: buildSearchParams(query as ListQuery<Record<string, unknown>>),
      options,
    })
    return verifySchemaFingerprint(httpConfig, res)
  }

  return {
    list: async (query, options) => toListResult(await fetchPage(query, options)),
    first: async (query, options) => toFirstResult(await fetchPage({ ...query, limit: 1 }, options)),
  }
}
