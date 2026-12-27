// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type { IClock } from '@beechcms/core'
import { D1IdempotencyRepository } from '../../shared/db/repositories/idempotency.repository.d1'
import { D1TimeTrapTokenRepository } from '../../shared/db/repositories/time-trap-token.repository.d1'

/** Off the hour, so it does not share a tick with the jobs that run on minute 0. */
const PRUNE_MINUTE = 7

/** True when the cron tick at `scheduledTimeMs` (UTC) is the hourly prune tick. */
export function isSubmissionRecordPruneTick(scheduledTimeMs: number): boolean {
  return new Date(scheduledTimeMs).getUTCMinutes() === PRUNE_MINUTE
}

/**
 * Deletes expired idempotency records and time-trap tokens. Every public submission adds one, and nothing
 * else removes them. Stateless: a skipped tick is caught up by the next one.
 */
export async function pruneSubmissionRecords(db: D1Database, clock: IClock): Promise<void> {
  const now = clock.nowSeconds()
  await new D1IdempotencyRepository(db, clock).cleanup(now)
  await new D1TimeTrapTokenRepository(db).cleanup(now)
}
