// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { BeechBrowserClient, BeechBrowserClientConfig, Listable, ListQuery, RequestOptions } from '../types.js'
import { FluentQueryBuilder, buildSearchParams } from '../query-builder.js'
import { request, resolveBrowserConfig, verifySchemaFingerprint } from '../http.js'
import { toFirstResult, toListResult } from '../result.js'

export function createBeechBrowserClient<TRegistry = Record<string, unknown>>(
  config: BeechBrowserClientConfig,
): BeechBrowserClient<TRegistry> {
  const httpConfig = resolveBrowserConfig(config)

  return {
    collection(seed) {
      type TRow = TRegistry[typeof seed]
      const enc = encodeURIComponent(seed)
      
      const executor = {
        list: async (q: ListQuery<TRow>, options?: RequestOptions) => {
          const res = await request<Listable<TRow>>(httpConfig, 'GET', `/${enc}`, {
            params: buildSearchParams(q as ListQuery<Record<string, unknown>>),
            options,
          })
          return toListResult(verifySchemaFingerprint(httpConfig, res))
        },
        first: async (q: ListQuery<TRow>, options?: RequestOptions) => {
          // to get first, we can just limit to 1
          const qFirst = { ...q, limit: 1 }
          const res = await request<Listable<TRow>>(httpConfig, 'GET', `/${enc}`, {
            params: buildSearchParams(qFirst as ListQuery<Record<string, unknown>>),
            options,
          })
          return toFirstResult(verifySchemaFingerprint(httpConfig, res))
        }
      }
      return new FluentQueryBuilder<TRow>(executor)
    },
  }
}

/**
 * Alias for createBeechBrowserClient.
 * @deprecated Same name as the read-and-write factory in `@beechcms/client/server`. Use `createBeechBrowserClient`.
 */
export const createBeechClient = createBeechBrowserClient
