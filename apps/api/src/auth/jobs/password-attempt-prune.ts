// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { PASSWORD_ATTEMPT_LIMIT, PasswordAttemptGuard, type IClock } from '@beechcms/core'
import { D1PasswordAttemptRepository } from '../../shared/db/repositories/d1-password-attempt.repository'

/** One window length, so an elapsed window stays in D1 for at most one more window. */
const PRUNE_INTERVAL_MINUTES = PASSWORD_ATTEMPT_LIMIT.windowSeconds / 60

/** True when the cron tick at `scheduledTimeMs` (UTC) falls on a prune minute. */
export function isPasswordAttemptPruneTick(scheduledTimeMs: number): boolean {
  return new Date(scheduledTimeMs).getUTCMinutes() % PRUNE_INTERVAL_MINUTES === 0
}

/**
 * Deletes elapsed password attempt windows. Rows for addresses nobody owns are created by every sign-in
 * attempt, and nothing else removes them. Stateless: a skipped tick is caught up by the next one.
 */
export function prunePasswordAttempts(db: D1Database, clock: IClock): Promise<number> {
  return new PasswordAttemptGuard({ repository: new D1PasswordAttemptRepository(db), clock }).pruneExpired()
}
