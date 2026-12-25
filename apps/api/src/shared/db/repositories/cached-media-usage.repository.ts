// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { IClock, IMediaUsageRepository, ISeedRepository, MediaUsageIndex, Seed } from '@beechcms/core'

/** How long readers may reuse one scan of every table that can reference media. */
export const MEDIA_USAGE_TTL_MS = 60_000

interface CachedScan {
  signature: string
  expiresAt: number
  index: Promise<MediaUsageIndex>
}

/**
 * Read-through cache for the full media usage scan behind the library, the storage report and the stats (#840).
 * Concurrent callers share one in-flight scan. `fresh` bypasses the cache, and its result
 * replaces the cached one.
 */
export class CachedMediaUsageRepository implements IMediaUsageRepository {
  private cached: CachedScan | undefined

  constructor(
    private readonly inner: IMediaUsageRepository,
    private readonly clock: IClock,
    private readonly seeds: Pick<ISeedRepository, 'getRegistryVersion'>,
    private readonly ttlMs: number = MEDIA_USAGE_TTL_MS,
  ) {}

  async scan(options?: { fresh?: boolean }): Promise<MediaUsageIndex> {
    // Every seed mutation (create, extend, soft delete, restore) bumps the version and changes the scanned tables.
    const signature = String(await this.seeds.getRegistryVersion())
    const now = this.clock.now()

    if (!options?.fresh && this.cached && this.cached.signature === signature && now < this.cached.expiresAt) {
      return this.cached.index
    }

    const entry: CachedScan = { signature, expiresAt: now + this.ttlMs, index: this.inner.scan() }
    this.cached = entry
    // A failed scan must not be served again.
    entry.index.catch(() => {
      if (this.cached === entry) this.cached = undefined
    })
    return entry.index
  }

  /** Titles are labels read per request; never cached. */
  readEntryTitles(seed: Seed, entryIds: readonly string[]): Promise<ReadonlyMap<string, unknown>> {
    return this.inner.readEntryTitles(seed, entryIds)
  }
}
