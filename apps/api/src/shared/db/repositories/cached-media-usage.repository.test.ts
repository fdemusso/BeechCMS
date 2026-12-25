// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { IMediaUsageRepository, ISeedRepository, MediaUsageIndex, Seed } from '@beechcms/core'
import { FixedClock } from '@beechcms/testing'
import { CachedMediaUsageRepository, MEDIA_USAGE_TTL_MS } from './cached-media-usage.repository'

function indexOf(...keys: string[]): MediaUsageIndex {
  return { references: new Map(keys.map(key => [key, []])) }
}

describe('CachedMediaUsageRepository', () => {
  let scan: Mock<IMediaUsageRepository['scan']>
  let readEntryTitles: Mock<IMediaUsageRepository['readEntryTitles']>
  let registryVersion: number
  let seeds: Pick<ISeedRepository, 'getRegistryVersion'>
  let clock: FixedClock
  let cached: CachedMediaUsageRepository

  beforeEach(() => {
    scan = vi.fn<IMediaUsageRepository['scan']>().mockImplementation(async () => indexOf('a.png'))
    readEntryTitles = vi.fn<IMediaUsageRepository['readEntryTitles']>().mockResolvedValue(new Map([['e1', 'Title']]))
    registryVersion = 1
    seeds = { getRegistryVersion: async () => registryVersion }
    clock = new FixedClock(1_000_000)
    cached = new CachedMediaUsageRepository({ scan, readEntryTitles }, clock, seeds)
  })

  it('serves repeated reads inside the TTL from one scan', async () => {
    const first = await cached.scan()
    clock.advance(MEDIA_USAGE_TTL_MS - 1)
    const second = await cached.scan()

    expect(second).toBe(first)
    expect(scan).toHaveBeenCalledTimes(1)
  })

  it('scans again once the TTL has elapsed', async () => {
    await cached.scan()

    clock.advance(MEDIA_USAGE_TTL_MS)
    await cached.scan()

    expect(scan).toHaveBeenCalledTimes(2)
  })

  it('shares one in-flight scan between concurrent callers', async () => {
    await Promise.all([cached.scan(), cached.scan(), cached.scan()])

    expect(scan).toHaveBeenCalledTimes(1)
  })

  it('bypasses the cache for a fresh read and caches that result', async () => {
    await cached.scan()

    await cached.scan({ fresh: true })
    await cached.scan()

    expect(scan).toHaveBeenCalledTimes(2)
  })

  it('does not reuse a scan taken under a different seed registry version', async () => {
    await cached.scan()

    registryVersion = 2
    await cached.scan()

    expect(scan).toHaveBeenCalledTimes(2)
  })

  it('does not cache a failed scan', async () => {
    scan.mockRejectedValueOnce(new Error('D1 down'))

    await expect(cached.scan()).rejects.toThrow('D1 down')
    const retry = await cached.scan()

    expect([...retry.references.keys()]).toEqual(['a.png'])
    expect(scan).toHaveBeenCalledTimes(2)
  })

  it('delegates readEntryTitles on every call and never caches it', async () => {
    const seed = { slug: 'posts' } as Seed

    const first = await cached.readEntryTitles(seed, ['e1'])
    await cached.readEntryTitles(seed, ['e1'])

    expect(first.get('e1')).toBe('Title')
    expect(readEntryTitles).toHaveBeenCalledTimes(2)
    expect(readEntryTitles).toHaveBeenCalledWith(seed, ['e1'])
  })
})
