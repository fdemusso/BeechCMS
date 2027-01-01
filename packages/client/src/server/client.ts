// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { BeechServerClientConfig, BeechServerClient, Single, RequestOptions, CreateInput, UpdateInput } from '../types.js'
import { FluentQueryBuilder } from '../query-builder.js'
import { request, resolveServerConfig, verifySchemaFingerprint } from '../http.js'
import { createReadExecutor } from '../read-executor.js'
import { toRowResult } from '../result.js'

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
      const builder = new FluentQueryBuilder<TRow>(createReadExecutor<TRow>(httpConfig, seed))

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

