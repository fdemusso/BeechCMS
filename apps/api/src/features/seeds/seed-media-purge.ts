// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  generateDropTable,
  MEDIA_CARRYING_BRANCH_TYPES,
  type BeechBucket,
  type IClock,
  type IIdGenerator,
  type IMediaUsageRepository,
  type ISchemaMutator,
  type ISeedMediaPurgeRepository,
} from '@beechcms/core'
import { readSeedTables } from '../../shared/seeds/read-seed-state'
import { planReferenceTeardown } from '../../shared/seeds/relation-storage'
import { withoutReferencedMedia } from '../../shared/storage/referenced-media'
import { extractMediaKeysFromData } from '../../shared/utils/media-utils'

export const SEED_MEDIA_PURGE_JOB = 'seed-media-purge'
const ROW_PAGE_SIZE = 100
const KEY_PAGE_SIZE = 25
const LEASE_SECONDS = 120

export interface SeedMediaPurgeDependencies {
  repository: ISeedMediaPurgeRepository
  bucket: BeechBucket
  clock: IClock
  schemaMutator: ISchemaMutator
  idGenerator: IIdGenerator
  /** Keeps staged files that anything else still references. */
  mediaUsageRepository: Pick<IMediaUsageRepository, 'scan'>
}

/** Runs one bounded step; the persisted job survives transport failures and retries. */
export async function runSeedMediaPurgeStep(id: string, deps: SeedMediaPurgeDependencies): Promise<boolean> {
  const { repository, bucket, clock, idGenerator, mediaUsageRepository, schemaMutator } = deps
  const token = idGenerator.uuid()
  const job = await repository.claim(id, token, clock.nowSeconds(), LEASE_SECONDS)
  if (!job) return false

  try {
    if (job.phase === 'purging') {
      const keys = await repository.listKeys(id, KEY_PAGE_SIZE)
      // The seed's tables are dropped and its templates deleted, so any remaining reference is someone else's.
      const deletable = new Set(await withoutReferencedMedia(keys, mediaUsageRepository))
      for (const key of keys) {
        if (deletable.has(key)) {
          await bucket.delete(key)
          await repository.completeKey(id, token, key, clock.nowSeconds())
        } else {
          await repository.unstageKey(id, token, key, clock.nowSeconds())
        }
      }
      if (keys.length < KEY_PAGE_SIZE) {
        await repository.finish(id, token, clock.nowSeconds())
        return false
      }
      return true
    }

    const table = `content_${job.slug}${job.phase === 'drafts' ? '_drafts' : ''}`
    const mediaAliases = job.definition.branches
      .filter(branch => MEDIA_CARRYING_BRANCH_TYPES.has(branch.type))
      .map(branch => branch.alias)
    // `content_{slug}_drafts` may be the table of another seed: its files are not ours to delete.
    const { tables } = await readSeedTables(repository, job.definition)
    const physicalColumns = tables.get(table)
    const columns = mediaAliases.filter(alias => physicalColumns?.has(alias))

    if (columns.length > 0) {
      const rows = await repository.readPage(table, columns, job.cursor, ROW_PAGE_SIZE)
      const keys = rows.flatMap(row => extractMediaKeysFromData(job.definition, row.data))
      const cursor = rows.at(-1)?.rowid ?? job.cursor
      await repository.stagePage(id, token, cursor, keys, clock.nowSeconds())
      if (rows.length === ROW_PAGE_SIZE) return true
    }

    if (job.phase === 'live' && job.definition.allowDrafts) {
      await repository.moveToDrafts(id, token, clock.nowSeconds())
    } else {
      try {
        const teardown = await planReferenceTeardown(schemaMutator, job.slug)
        await repository.dropAndStartPurge(id, token, [...teardown, ...generateDropTable(job.definition, { tables })], clock.nowSeconds())
      } catch (error) {
        // D1 rolls the DROP batch back; restore the seed's prior status while all content and media still exist.
        await repository.abortDrop(id, token, clock.nowSeconds())
        console.error(`[seed-purge] DROP failed for '${job.slug}'; seed status restored`, error)
        return false
      }
    }
    return true
  } finally {
    await repository.release(id, token)
  }
}
