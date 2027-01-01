// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { BeechBrowserClient, BeechBrowserClientConfig } from '../types.js'
import { FluentQueryBuilder } from '../query-builder.js'
import { resolveBrowserConfig } from '../http.js'
import { createReadExecutor } from '../read-executor.js'

export function createBeechBrowserClient<TRegistry = Record<string, unknown>>(
  config: BeechBrowserClientConfig,
): BeechBrowserClient<TRegistry> {
  const httpConfig = resolveBrowserConfig(config)

  return {
    collection(seed) {
      type TRow = TRegistry[typeof seed]
      return new FluentQueryBuilder<TRow>(createReadExecutor<TRow>(httpConfig, seed))
    },
  }
}

/**
 * Alias for createBeechBrowserClient.
 * @deprecated Same name as the read-and-write factory in `@beechcms/client/server`. Use `createBeechBrowserClient`.
 */
export const createBeechClient = createBeechBrowserClient
