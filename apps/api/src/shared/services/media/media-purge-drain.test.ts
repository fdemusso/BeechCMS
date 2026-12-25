// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { MEDIA_PURGE_BATCH_SIZE, type IMediaCachePurger, type IMediaPurgeQueue, type MediaPurgeOutcome, type PendingMediaPurge } from '@beechcms/core'
import { mediaPurgeBackoffSeconds } from '../../db/repositories/media-purge-queue.repository.d1'
import { drainMediaPurges } from './media-purge-drain'

/** In-memory stand-in for the D1 queue: it only has to hand out due rows and record what the drain reports. */
class FakeQueue implements IMediaPurgeQueue {
  readonly completed: string[] = []
  readonly retried: PendingMediaPurge[] = []
  constructor(private waiting: PendingMediaPurge[]) {}

  async enqueue(): Promise<void> {}
  async claim(limit: number): Promise<PendingMediaPurge[]> {
    return this.waiting.splice(0, limit)
  }
  async complete(keys: readonly string[]): Promise<void> {
    this.completed.push(...keys)
  }
  async retry(pending: readonly PendingMediaPurge[]): Promise<void> {
    this.retried.push(...pending)
  }
}

const pendingOf = (count: number): PendingMediaPurge[] => Array.from({ length: count }, (_, index) => ({ key: `k${index}`, attempts: 0 }))

function purgerAnswering(answer: (keys: readonly string[], call: number) => Partial<MediaPurgeOutcome>): IMediaCachePurger & { calls: string[][] } {
  const calls: string[][] = []
  return {
    enabled: true,
    calls,
    async purge(keys) {
      calls.push([...keys])
      const result = answer(keys, calls.length)
      return { purged: [...keys], failed: [], rateLimited: false, ...result }
    },
  }
}

describe('drainMediaPurges', () => {
  it('purges the queue in batches of 30 and forgets what was purged', async () => {
    const queue = new FakeQueue(pendingOf(65))
    const purger = purgerAnswering(() => ({}))

    await drainMediaPurges({ queue, purger })

    expect(purger.calls.map((call) => call.length)).toEqual([MEDIA_PURGE_BATCH_SIZE, MEDIA_PURGE_BATCH_SIZE, 5])
    expect(queue.completed).toHaveLength(65)
    expect(queue.retried).toEqual([])
  })

  it('puts the keys that failed back with their attempts and completes the rest', async () => {
    const queue = new FakeQueue([{ key: 'a', attempts: 2 }, { key: 'b', attempts: 0 }])
    const purger = purgerAnswering(() => ({ purged: ['b'], failed: ['a'] }))

    await drainMediaPurges({ queue, purger })

    expect(queue.completed).toEqual(['b'])
    expect(queue.retried).toEqual([{ key: 'a', attempts: 2 }])
  })

  it('stops at a rate limit, leaving the unclaimed keys queued', async () => {
    const queue = new FakeQueue(pendingOf(90))
    const purger = purgerAnswering((keys) => ({ purged: [], failed: [...keys], rateLimited: true }))

    await drainMediaPurges({ queue, purger })

    expect(purger.calls).toHaveLength(1)
    expect(queue.retried).toHaveLength(MEDIA_PURGE_BATCH_SIZE)
    expect(await queue.claim(100)).toHaveLength(60)
  })

  it('takes no more rounds than allowed', async () => {
    const queue = new FakeQueue(pendingOf(100))
    const purger = purgerAnswering(() => ({}))

    await drainMediaPurges({ queue, purger }, 2)

    expect(purger.calls).toHaveLength(2)
  })

  it('does not call the purger when nothing is queued', async () => {
    const purger = purgerAnswering(() => ({}))

    await drainMediaPurges({ queue: new FakeQueue([]), purger })

    expect(purger.calls).toEqual([])
  })
})

describe('mediaPurgeBackoffSeconds', () => {
  it('doubles from a minute and is capped at an hour', () => {
    const waits = [1, 2, 3, 7, 20].map(mediaPurgeBackoffSeconds)

    expect(waits).toEqual([60, 120, 240, 3600, 3600])
  })
})
