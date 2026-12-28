// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { BeechServerClientConfig, BeechServerClient, Listable, ListQuery, Single, RequestOptions, CreateInput, UpdateInput } from '../types.js'
import { FluentQueryBuilder, buildSearchParams } from '../query-builder.js'
import { request, resolveServerConfig, verifySchemaFingerprint } from '../http.js'
import { toFirstResult, toListResult, toRowResult } from '../result.js'

function normalizeInput(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return input
  }
  const obj = input as Record<string, unknown>
  if ('data' in obj && obj.data && typeof obj.data === 'object') {
    return input
  }
  const { slug, status, ...rest } = obj
  return {
    data: rest,
    ...(typeof slug === 'string' ? { slug } : {}),
    ...(typeof status === 'string' ? { status } : {}),
  }
}

export function createBeechServerClient<TRegistry = Record<string, unknown>>(
  config: BeechServerClientConfig,
): BeechServerClient<TRegistry> {
  const httpConfig = resolveServerConfig(config)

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
          const qFirst = { ...q, limit: 1 }
          const res = await request<Listable<TRow>>(httpConfig, 'GET', `/${enc}`, {
            params: buildSearchParams(qFirst as ListQuery<Record<string, unknown>>),
            options,
          })
          return toFirstResult(verifySchemaFingerprint(httpConfig, res))
        }
      }
      
      const builder = new FluentQueryBuilder<TRow>(executor)
      
      // Merge create/update methods into the returned object
      return Object.assign(builder, {
        create: async (input: CreateInput<TRow>, options?: RequestOptions) => {
          const body = normalizeInput(input)
          const res = await request<Single<TRow>>(httpConfig, 'POST', `/${enc}/add`, { body, options })
          return toRowResult(verifySchemaFingerprint(httpConfig, res))
        },
        update: async (id: string, input: UpdateInput<TRow>, options?: RequestOptions) => {
          const body = normalizeInput(input)
          const res = await request<Single<TRow>>(httpConfig, 'PUT', `/${enc}/edit/${encodeURIComponent(id)}`, { body, options })
          return toRowResult(verifySchemaFingerprint(httpConfig, res))
        },
      })
    },
  }
}

/**
 * Alias for createBeechServerClient.
 * @deprecated Same name as the read-only factory in `@beechcms/client/browser`. Use `createBeechServerClient`.
 */
export const createBeechClient = createBeechServerClient

