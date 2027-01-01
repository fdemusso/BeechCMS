// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { SystemIdGenerator, type IClock } from '@beechcms/core'
import { D1AgentIntentRepository } from '../../../shared/db/repositories/d1-agent-intent.repository'

/** Intents are deleted this long after they expired, whatever became of them. Long enough to look back at a recent decision. */
export const AGENT_INTENT_RETENTION_DAYS = 30

/** Rows deleted per run, so the first run on a large table stays a short query. Drains 12 000 rows a day. */
export const AGENT_INTENT_PRUNE_BATCH = 500

/** Kept apart from the minutes the other hourly jobs run at. */
const PRUNE_MINUTE = 23

/** True when the cron tick at `scheduledTimeMs` (UTC) is the hourly one of this job. */
export function isAgentIntentPruneTick(scheduledTimeMs: number): boolean {
  return new Date(scheduledTimeMs).getUTCMinutes() === PRUNE_MINUTE
}

/**
 * Deletes the intents past the retention window, oldest first. Age counts from `expires_at`, which every intent has:
 * one nobody decided stays `pending` in the table, and is as finished as the others. Stateless: a skipped tick is
 * caught up by the next one.
 *
 * @returns How many intents were deleted.
 */
export async function pruneAgentIntents(db: D1Database, clock: IClock): Promise<number> {
  const expiredBefore = clock.nowSeconds() - AGENT_INTENT_RETENTION_DAYS * 86_400
  return new D1AgentIntentRepository(db, SystemIdGenerator).deleteExpiredBefore(expiredBefore, AGENT_INTENT_PRUNE_BATCH)
}
