// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import type { AppEnv } from '../../types'

/**
 * Runs `work` without delaying the response and keeps the Worker alive until it ends. `work` must handle its own
 * errors. Outside a Workers runtime, where no execution context exists, it simply runs.
 */
export function runInBackground(context: Context<AppEnv>, work: () => Promise<void>): void {
  const pending = work()
  try {
    context.executionCtx.waitUntil(pending)
  } catch {
    // No execution context: the work is already running.
  }
}
