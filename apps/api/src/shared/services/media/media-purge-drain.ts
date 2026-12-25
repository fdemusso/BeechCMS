// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { MEDIA_PURGE_BATCH_SIZE, type IMediaCachePurger, type IMediaPurgeQueue } from '@beechcms/core'

/** Rounds per drain after a write; the cron drains the rest. */
export const PURGE_DRAIN_MAX_ROUNDS = 5

export interface MediaPurgeDrainDependencies {
  queue: IMediaPurgeQueue
  purger: IMediaCachePurger
}

/**
 * Purges queued files from the cache in batches of `MEDIA_PURGE_BATCH_SIZE`, up to `maxRounds` batches. A key
 * the purger could not purge goes back to the queue with a backoff; a rate-limited purge ends the drain, since
 * the next batch would be refused too. A failed purge never throws: its row is what keeps it from being lost.
 *
 * @see docs/features/media-engine.md#who-can-read-a-file
 */
export async function drainMediaPurges({ queue, purger }: MediaPurgeDrainDependencies, maxRounds = PURGE_DRAIN_MAX_ROUNDS): Promise<void> {
  for (let round = 0; round < maxRounds; round++) {
    const claimed = await queue.claim(MEDIA_PURGE_BATCH_SIZE)
    if (claimed.length === 0) return
    const outcome = await purger.purge(claimed.map((entry) => entry.key))
    const purged = new Set(outcome.purged)
    await queue.complete(outcome.purged)
    await queue.retry(claimed.filter((entry) => !purged.has(entry.key)))
    if (outcome.rateLimited || claimed.length < MEDIA_PURGE_BATCH_SIZE) return
  }
}
