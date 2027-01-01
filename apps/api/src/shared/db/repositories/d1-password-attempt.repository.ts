// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type { AttemptLimit, IPasswordAttemptRepository, PasswordAttemptReservation } from '@beechcms/core'

function changesOf(result: D1Result): number {
  return result.meta?.changes ?? 0
}

/** Only place that holds `password_attempts` SQL. Sees hashed account keys, never addresses. */
export class D1PasswordAttemptRepository implements IPasswordAttemptRepository {
  constructor(private readonly db: D1Database) {}

  async reserve(accountKey: string, nowSeconds: number, limit: AttemptLimit): Promise<PasswordAttemptReservation> {
    const windowExpiredAtOrBefore = nowSeconds - limit.windowSeconds
    // One statement: the restart, the increment and the read cannot interleave with a parallel request.
    // SET expressions all read the pre-update row. The count stops at limit + 2: limit + 1 is the first
    // refusal and limit + 2 every later one, so a single attempt per window reads the former.
    const row = await this.db
      .prepare(
        `INSERT INTO password_attempts (account_key, attempt_count, window_started_at)
         VALUES (?, 1, ?)
         ON CONFLICT(account_key) DO UPDATE SET
           attempt_count = CASE
             WHEN window_started_at <= ? THEN 1
             ELSE MIN(attempt_count + 1, ?) END,
           window_started_at = CASE
             WHEN window_started_at <= ? THEN excluded.window_started_at
             ELSE window_started_at END
         RETURNING attempt_count, window_started_at`
      )
      .bind(accountKey, nowSeconds, windowExpiredAtOrBefore, limit.maxAttempts + 2, windowExpiredAtOrBefore)
      .first<{ attempt_count: number; window_started_at: number }>()
    if (!row) throw new Error('password_attempts upsert returned no row')
    return {
      allowed: row.attempt_count <= limit.maxAttempts,
      isFirstRefusal: row.attempt_count === limit.maxAttempts + 1,
      windowStartedAt: row.window_started_at,
    }
  }

  async clear(accountKey: string): Promise<void> {
    await this.db.prepare('DELETE FROM password_attempts WHERE account_key = ?').bind(accountKey).run()
  }

  async deleteExpired(windowStartedAtOrBefore: number): Promise<number> {
    const result = await this.db
      .prepare('DELETE FROM password_attempts WHERE window_started_at <= ?')
      .bind(windowStartedAtOrBefore)
      .run()
    return changesOf(result)
  }
}
