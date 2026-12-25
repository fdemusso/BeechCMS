// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from 'vitest'
import { deleteMediaObjects, deleteR2Objects, type DeleteR2ObjectsContext } from './upload'

const mediaPurgeQueue = { enqueue: vi.fn().mockResolvedValue(undefined) }

describe('deleteR2Objects', () => {
  it('successfully deletes, untracks, and decrements storage for a tracked key', async () => {
    const bucket = { delete: vi.fn().mockResolvedValue(undefined) }
    const mediaRepository = {
      getByKey: vi.fn().mockResolvedValue({ key: 'file1.png', size_bytes: 100 }),
      untrack: vi.fn().mockResolvedValue(undefined),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockResolvedValue(undefined),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    await deleteR2Objects(c, ['file1.png'])

    expect(mediaRepository.getByKey).toHaveBeenCalledWith('file1.png')
    expect(bucket.delete).toHaveBeenCalledWith('file1.png')
    expect(mediaRepository.untrack).toHaveBeenCalledWith('file1.png')
    expect(systemStatsRepository.decrementStorage).toHaveBeenCalledWith(100)
  })

  it('fails and throws error if key is not tracked in database', async () => {
    const bucket = { delete: vi.fn().mockResolvedValue(undefined) }
    const mediaRepository = {
      getByKey: vi.fn().mockResolvedValue(null),
      untrack: vi.fn().mockResolvedValue(undefined),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockResolvedValue(undefined),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    await expect(deleteR2Objects(c, ['untracked-file.png'])).rejects.toThrow('Media object not found: untracked-file.png')

    expect(mediaRepository.getByKey).toHaveBeenCalledWith('untracked-file.png')
    expect(bucket.delete).not.toHaveBeenCalled()
    expect(mediaRepository.untrack).not.toHaveBeenCalled()
    expect(systemStatsRepository.decrementStorage).not.toHaveBeenCalled()
  })

  it('does not treat a getByKey rejection as "not tracked" (avoids leaking the R2 object)', async () => {
    const bucket = { delete: vi.fn().mockResolvedValue(undefined) }
    const mediaRepository = {
      getByKey: vi.fn().mockRejectedValue(new Error('D1_ERROR: database is locked')),
      untrack: vi.fn().mockResolvedValue(undefined),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockResolvedValue(undefined),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    await expect(deleteR2Objects(c, ['flaky-lookup.png'])).rejects.not.toThrow('Media object not found')
    await expect(deleteR2Objects(c, ['flaky-lookup.png'])).rejects.toThrow('flaky-lookup.png')

    expect(mediaRepository.getByKey).toHaveBeenCalledWith('flaky-lookup.png')
    expect(bucket.delete).not.toHaveBeenCalled()
    expect(mediaRepository.untrack).not.toHaveBeenCalled()
    expect(systemStatsRepository.decrementStorage).not.toHaveBeenCalled()
  })

  it('does not untrack or decrement stats if R2 deletion fails', async () => {
    const bucket = { delete: vi.fn().mockRejectedValue(new Error('S3 Connection Failed')) }
    const mediaRepository = {
      getByKey: vi.fn().mockResolvedValue({ key: 'file1.png', size_bytes: 100 }),
      untrack: vi.fn().mockResolvedValue(undefined),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockResolvedValue(undefined),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    await expect(deleteR2Objects(c, ['file1.png'])).rejects.toThrow('S3 Connection Failed')

    expect(bucket.delete).toHaveBeenCalledWith('file1.png')
    expect(mediaRepository.untrack).not.toHaveBeenCalled()
    expect(systemStatsRepository.decrementStorage).not.toHaveBeenCalled()
  })

  it('surfaces an error when untrack fails after a successful R2 delete, instead of silently swallowing it', async () => {
    const bucket = { delete: vi.fn().mockResolvedValue(undefined) }
    const mediaRepository = {
      getByKey: vi.fn().mockResolvedValue({ key: 'file1.png', size_bytes: 100 }),
      untrack: vi.fn().mockRejectedValue(new Error('D1_ERROR: database is locked')),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockResolvedValue(undefined),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    await expect(deleteR2Objects(c, ['file1.png'])).rejects.toThrow('file1.png')

    // R2 object is already gone even though the DB row is now out of sync.
    expect(bucket.delete).toHaveBeenCalledWith('file1.png')
    expect(mediaRepository.untrack).toHaveBeenCalledWith('file1.png')
    expect(systemStatsRepository.decrementStorage).not.toHaveBeenCalled()
  })

  it('surfaces an error when decrementStorage fails after a successful untrack', async () => {
    const bucket = { delete: vi.fn().mockResolvedValue(undefined) }
    const mediaRepository = {
      getByKey: vi.fn().mockResolvedValue({ key: 'file1.png', size_bytes: 100 }),
      untrack: vi.fn().mockResolvedValue(undefined),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockRejectedValue(new Error('D1_ERROR: database is locked')),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    await expect(deleteR2Objects(c, ['file1.png'])).rejects.toThrow('file1.png')

    expect(mediaRepository.untrack).toHaveBeenCalledWith('file1.png')
    expect(systemStatsRepository.decrementStorage).toHaveBeenCalledWith(100)
  })

  it('still untracks/decrements the other keys when one key fails, and reports only the failed one', async () => {
    const bucket = { delete: vi.fn().mockResolvedValue(undefined) }
    const mediaRepository = {
      getByKey: vi.fn().mockImplementation((key: string) =>
        Promise.resolve({ key, size_bytes: 100 })
      ),
      untrack: vi.fn().mockImplementation((key: string) =>
        key === 'bad.png' ? Promise.reject(new Error('D1_ERROR: database is locked')) : Promise.resolve(undefined)
      ),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockResolvedValue(undefined),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    await expect(deleteR2Objects(c, ['good.png', 'bad.png'])).rejects.toThrow('bad.png')

    expect(mediaRepository.untrack).toHaveBeenCalledWith('good.png')
    expect(systemStatsRepository.decrementStorage).toHaveBeenCalledWith(100)
  })

  it('Issue #347: deduplicates duplicate keys and decrements storage only once', async () => {
    const bucket = { delete: vi.fn().mockResolvedValue(undefined) }
    const mediaRepository = {
      getByKey: vi.fn().mockResolvedValue({ key: 'duplicate.png', size_bytes: 500 }),
      untrack: vi.fn().mockResolvedValue(undefined),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockResolvedValue(undefined),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    await deleteR2Objects(c, ['duplicate.png', 'duplicate.png', 'duplicate.png'])

    expect(mediaRepository.getByKey).toHaveBeenCalledTimes(1)
    expect(bucket.delete).toHaveBeenCalledTimes(1)
    expect(mediaRepository.untrack).toHaveBeenCalledTimes(1)
    expect(systemStatsRepository.decrementStorage).toHaveBeenCalledTimes(1)
    expect(systemStatsRepository.decrementStorage).toHaveBeenCalledWith(500)
  })

  it('Issue #349: waits for all operations to settle and aggregates both bucket and untrack failures', async () => {
    const bucket = {
      delete: vi.fn().mockImplementation((key: string) =>
        key === 'keyA.png' ? Promise.reject(new Error('S3 network timeout')) : Promise.resolve(undefined)
      ),
    }
    const mediaRepository = {
      getByKey: vi.fn().mockImplementation((key: string) =>
        Promise.resolve({ key, size_bytes: 300 })
      ),
      untrack: vi.fn().mockImplementation((key: string) =>
        key === 'keyB.png' ? Promise.reject(new Error('D1 database busy')) : Promise.resolve(undefined)
      ),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockResolvedValue(undefined),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    let thrownError: Error | null = null
    try {
      await deleteR2Objects(c, ['keyA.png', 'keyB.png'])
    } catch (err: any) {
      thrownError = err
    }

    expect(thrownError).not.toBeNull()
    expect(thrownError?.message).toContain('S3 network timeout')
    expect(thrownError?.message).toContain('1 media row(s) now out of sync (R2 object deleted but DB untrack/decrement failed): keyB.png')

    // keyA failed at bucket delete, so mediaRepository.untrack should NOT be called for keyA
    expect(mediaRepository.untrack).not.toHaveBeenCalledWith('keyA.png')
    // keyB succeeded at bucket delete, so untrack was called and failed
    expect(bucket.delete).toHaveBeenCalledWith('keyB.png')
    expect(mediaRepository.untrack).toHaveBeenCalledWith('keyB.png')
  })

  it('Security: safely handles prototype pollution keys without throwing unexpected prototype errors', async () => {
    const bucket = { delete: vi.fn().mockResolvedValue(undefined) }
    const mediaRepository = {
      getByKey: vi.fn().mockResolvedValue(null),
      untrack: vi.fn().mockResolvedValue(undefined),
    }
    const systemStatsRepository = {
      decrementStorage: vi.fn().mockResolvedValue(undefined),
    }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as any

    const reservedKeys = ['constructor', 'toString', '__proto__', 'valueOf', 'hasOwnProperty']
    for (const key of reservedKeys) {
      await expect(deleteR2Objects(c, [key])).rejects.toThrow(`Media object not found: ${key}`)
    }
  })

  it('queues the key for a cache purge, and leaves it tracked when the queue refuses it', async () => {
    const bucket = { delete: vi.fn().mockResolvedValue(undefined) }
    const mediaRepository = {
      getByKey: vi.fn().mockResolvedValue({ key: 'file1.png', size_bytes: 100 }),
      untrack: vi.fn().mockResolvedValue(undefined),
    }
    const systemStatsRepository = { decrementStorage: vi.fn().mockResolvedValue(undefined) }
    const refusing = { enqueue: vi.fn().mockRejectedValue(new Error('D1 down')) }
    const c = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue: refusing } } as any

    await expect(deleteR2Objects(c, ['file1.png'])).rejects.toThrow('Cache purge could not be queued for: file1.png')

    expect(refusing.enqueue).toHaveBeenCalledWith(['file1.png'], 'deleted')
    expect(mediaRepository.untrack).not.toHaveBeenCalled()
  })
})

describe('deleteMediaObjects', () => {
  function contextOf(options: {
    sizes?: Record<string, number>
    untrackedKeys?: string[]
    lookupFailureKeys?: string[]
    bucketFailureKeys?: string[]
    untrackFailureKeys?: string[]
  }) {
    const { sizes = {}, untrackedKeys = [], lookupFailureKeys = [], bucketFailureKeys = [], untrackFailureKeys = [] } = options
    const bucket = {
      delete: vi.fn(async (key: string) => {
        if (bucketFailureKeys.includes(key)) throw new Error('S3 Connection Failed')
      }),
    }
    const mediaRepository = {
      getByKey: vi.fn(async (key: string) => {
        if (lookupFailureKeys.includes(key)) throw new Error('D1_ERROR: database is locked')
        return untrackedKeys.includes(key) ? null : { key, size_bytes: sizes[key] ?? 0 }
      }),
      untrack: vi.fn(async (key: string) => {
        if (untrackFailureKeys.includes(key)) throw new Error('D1_ERROR: untrack failed')
      }),
    }
    const systemStatsRepository = { decrementStorage: vi.fn().mockResolvedValue(undefined) }
    const context = { var: { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } } as unknown as DeleteR2ObjectsContext
    return { context, bucket, mediaRepository, systemStatsRepository }
  }

  it('deletes a tracked object, untracks it and decrements the counter by its size', async () => {
    const { context, bucket, mediaRepository, systemStatsRepository } = contextOf({ sizes: { 'a.png': 100 } })

    const outcomes = await deleteMediaObjects(context, ['a.png'])

    expect(outcomes).toEqual([{ key: 'a.png', status: 'deleted', sizeBytes: 100 }])
    expect(bucket.delete).toHaveBeenCalledWith('a.png')
    expect(mediaRepository.untrack).toHaveBeenCalledWith('a.png')
    expect(systemStatsRepository.decrementStorage).toHaveBeenCalledWith(100)
  })

  it('reports a bucket failure as storage, keeps its row and counter, and still deletes the other keys', async () => {
    const { context, mediaRepository, systemStatsRepository } = contextOf({
      sizes: { 'bad.png': 10, 'good.png': 20 },
      bucketFailureKeys: ['bad.png'],
    })

    const outcomes = await deleteMediaObjects(context, ['bad.png', 'good.png'])

    expect(outcomes).toEqual([
      { key: 'bad.png', status: 'failed', reason: 'storage', detail: 'S3 Connection Failed' },
      { key: 'good.png', status: 'deleted', sizeBytes: 20 },
    ])
    expect(mediaRepository.untrack).not.toHaveBeenCalledWith('bad.png')
    expect(systemStatsRepository.decrementStorage).toHaveBeenCalledTimes(1)
    expect(systemStatsRepository.decrementStorage).toHaveBeenCalledWith(20)
  })

  it('reports a refused cache purge as cache_purge and keeps the row for a retry', async () => {
    const { context, mediaRepository } = contextOf({ sizes: { 'a.png': 5 } })
    context.var.mediaPurgeQueue = { ...mediaPurgeQueue, enqueue: vi.fn().mockRejectedValue(new Error('D1 down')) } as unknown as typeof context.var.mediaPurgeQueue

    const outcomes = await deleteMediaObjects(context, ['a.png'])

    expect(outcomes).toMatchObject([{ key: 'a.png', status: 'failed', reason: 'cache_purge' }])
    expect(mediaRepository.untrack).not.toHaveBeenCalled()
  })

  it('reports an untrack failure after the bucket delete as tracking', async () => {
    const { context, bucket } = contextOf({ sizes: { 'a.png': 5 }, untrackFailureKeys: ['a.png'] })

    const outcomes = await deleteMediaObjects(context, ['a.png'])

    expect(outcomes).toMatchObject([{ key: 'a.png', status: 'failed', reason: 'tracking' }])
    expect(bucket.delete).toHaveBeenCalledWith('a.png')
  })

  it('reports a null lookup as not_tracked and a rejected lookup as lookup, without touching the bucket', async () => {
    const { context, bucket } = contextOf({ untrackedKeys: ['ghost.png'], lookupFailureKeys: ['flaky.png'] })

    const outcomes = await deleteMediaObjects(context, ['ghost.png', 'flaky.png'])

    expect(outcomes).toEqual([
      { key: 'ghost.png', status: 'failed', reason: 'not_tracked', detail: 'Media object not found: ghost.png' },
      { key: 'flaky.png', status: 'failed', reason: 'lookup', detail: 'Media lookup failed for key, not deleted: flaky.png' },
    ])
    expect(bucket.delete).not.toHaveBeenCalled()
  })

  it('resolves with one failed outcome per key when every key fails', async () => {
    const { context } = contextOf({ untrackedKeys: ['a.png'], lookupFailureKeys: ['b.png'], bucketFailureKeys: ['c.png'] })

    const outcomes = await deleteMediaObjects(context, ['a.png', 'b.png', 'c.png'])

    expect(outcomes.map(outcome => outcome.status)).toEqual(['failed', 'failed', 'failed'])
  })

  it('produces one outcome per duplicated key, in first-seen order', async () => {
    const { context, bucket } = contextOf({})

    const outcomes = await deleteMediaObjects(context, ['b.png', 'a.png', 'b.png'])

    expect(outcomes.map(outcome => outcome.key)).toEqual(['b.png', 'a.png'])
    expect(bucket.delete).toHaveBeenCalledTimes(2)
  })
})
