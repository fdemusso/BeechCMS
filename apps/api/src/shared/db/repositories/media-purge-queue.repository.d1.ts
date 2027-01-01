// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { VALUE_LIST_SQL, valueListParam, type IClock, type IMediaPurgeQueue, type MediaPurgeReason, type PendingMediaPurge } from '@beechcms/core'

/** Seconds a claim keeps its rows away from other drains; a drain that dies frees them when it elapses. */
const MEDIA_PURGE_LEASE_SECONDS = 300
const MIN_BACKOFF_SECONDS = 60
const MAX_BACKOFF_SECONDS = 3600

/** Seconds to wait after the `attempts`-th failure: a minute, doubling, capped at an hour. */
export function mediaPurgeBackoffSeconds(attempts: number): number {
  return Math.min(MAX_BACKOFF_SECONDS, MIN_BACKOFF_SECONDS * 2 ** Math.max(0, attempts - 1))
}

export class D1MediaPurgeQueue implements IMediaPurgeQueue {
  constructor(private readonly db: D1Database, private readonly clock: IClock) {}

  async enqueue(keys: readonly string[], reason: MediaPurgeReason): Promise<void> {
    const unique = [...new Set(keys)]
    if (unique.length === 0) return
    const now = this.clock.nowSeconds()
    await this.db.batch(unique.map((key) => this.db.prepare(
      `INSERT INTO media_purge_pending (object_key, reason, created_at) VALUES (?, ?, ?)
       ON CONFLICT(object_key) DO UPDATE SET reason = excluded.reason WHERE excluded.reason = 'deleted'`,
    ).bind(key, reason, now)))
  }

  async claim(limit: number): Promise<PendingMediaPurge[]> {
    const now = this.clock.nowSeconds()
    const { results } = await this.db.prepare(
      `UPDATE media_purge_pending SET next_attempt_at = ?
       WHERE object_key IN (SELECT object_key FROM media_purge_pending WHERE next_attempt_at <= ? ORDER BY next_attempt_at, created_at LIMIT ?)
       RETURNING object_key, attempts`,
    ).bind(now + MEDIA_PURGE_LEASE_SECONDS, now, limit).all<{ object_key: string; attempts: number }>()
    return (results ?? []).map((row) => ({ key: row.object_key, attempts: row.attempts }))
  }

  async complete(keys: readonly string[]): Promise<void> {
    if (keys.length === 0) return
    await this.db.prepare(`DELETE FROM media_purge_pending WHERE object_key IN ${VALUE_LIST_SQL}`).bind(valueListParam(keys)).run()
  }

  async retry(pending: readonly PendingMediaPurge[]): Promise<void> {
    const now = this.clock.nowSeconds()
    const statements = pending.map(({ key, attempts }) => this.db.prepare(
      'UPDATE media_purge_pending SET attempts = ?, next_attempt_at = ? WHERE object_key = ?',
    ).bind(attempts + 1, now + mediaPurgeBackoffSeconds(attempts + 1), key))
    if (statements.length > 0) await this.db.batch(statements)
  }
}
