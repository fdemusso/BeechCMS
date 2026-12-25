// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { BeechBucket, IMediaPurgeQueue, MediaDeleteFailure, MediaObject, MediaRepository, SystemStatsRepository } from '@beechcms/core'

/**
 * Context dependencies required to execute media deletion operations.
 */
export interface DeleteR2ObjectsContext {
  /** Variables bound to the request context. */
  var: {
    /** Storage bucket instance used to delete the physical object. */
    bucket: BeechBucket
    /** Media repository used to look up and untrack media database records. */
    mediaRepository: MediaRepository
    /** System statistics repository used to decrement cumulative storage usage. */
    systemStatsRepository: SystemStatsRepository
    /** Queue that gets the deleted file's cached copies purged from the CDN. */
    mediaPurgeQueue: IMediaPurgeQueue
  }
}

/** Result of deleting one object: either removed and untracked, or why it was not. */
export type MediaObjectDeleteOutcome =
  | { key: string; status: 'deleted'; sizeBytes: number }
  | { key: string; status: 'failed'; reason: MediaDeleteFailure['reason']; detail: string }

/**
 * Deletes each object and its tracking, never throws: one outcome per unique key, in first-seen order.
 *
 * @remarks
 * For each unique key, the following sequence is performed:
 * 1. Looks up the media record in `mediaRepository` to obtain file size and ensure the key is tracked.
 *    A rejected lookup is `lookup`, a missing record is `not_tracked`; the bucket is not touched.
 * 2. Deletes the physical binary object from the storage `bucket`. A failure is `storage`: row and counter stay.
 * 3. Queues the CDN purge of the key. A failure is `cache_purge`: row and counter stay, so a retry queues it again.
 * 4. Untracks the media record and decrements cumulative storage. A failure is `tracking` (data drift).
 *
 * @param context - Context object holding `bucket`, `mediaRepository`, `systemStatsRepository` and `mediaPurgeQueue` in `context.var`.
 * @param objectKeys - Media storage object keys to delete.
 * @returns One outcome per unique key.
 */
export async function deleteMediaObjects(
  context: DeleteR2ObjectsContext,
  objectKeys: readonly string[]
): Promise<MediaObjectDeleteOutcome[]> {
  const { bucket, mediaRepository, systemStatsRepository, mediaPurgeQueue } = context.var
  const uniqueKeys = [...new Set(objectKeys)]

  return Promise.all(
    uniqueKeys.map(async (objectKey): Promise<MediaObjectDeleteOutcome> => {
      // Do not collapse a getByKey rejection (transient DB error) into the same
      // "not tracked" branch as a resolved null — the caller must be able to tell
      // a genuine orphan apart from a lookup failure, otherwise the R2 object is
      // silently skipped and leaked on every retry.
      let mediaObject: MediaObject | null
      try {
        mediaObject = await mediaRepository.getByKey(objectKey)
      } catch {
        return { key: objectKey, status: 'failed', reason: 'lookup', detail: `Media lookup failed for key, not deleted: ${objectKey}` }
      }
      if (!mediaObject) {
        return { key: objectKey, status: 'failed', reason: 'not_tracked', detail: `Media object not found: ${objectKey}` }
      }
      const mediaSizeBytes = mediaObject.size_bytes ?? 0

      // Let the bucket delete failure be recorded so we do not untrack or decrement stats.
      try {
        await bucket.delete(objectKey)
      } catch (deleteError) {
        const detail = deleteError instanceof Error ? deleteError.message : String(deleteError)
        return { key: objectKey, status: 'failed', reason: 'storage', detail }
      }

      // Queued before untracking: a refused purge keeps the row, so a retry finds the key again.
      try {
        await mediaPurgeQueue.enqueue([objectKey], 'deleted')
      } catch (enqueueError) {
        console.warn(`Failed to queue the cache purge of media object: ${objectKey}`, enqueueError)
        return { key: objectKey, status: 'failed', reason: 'cache_purge', detail: `Cache purge could not be queued for: ${objectKey}` }
      }

      try {
        await mediaRepository.untrack(objectKey)
        if (mediaSizeBytes > 0) {
          await systemStatsRepository.decrementStorage(mediaSizeBytes)
        }
      } catch (untrackError) {
        console.warn(`Failed to untrack media object: ${objectKey}`, untrackError)
        return { key: objectKey, status: 'failed', reason: 'tracking', detail: objectKey }
      }
      return { key: objectKey, status: 'deleted', sizeBytes: mediaSizeBytes }
    })
  )
}

/**
 * Deletes one or more media objects from the storage bucket and synchronizes database tracking and statistics.
 *
 * @remarks
 * Runs {@link deleteMediaObjects} and throws one composite error after all keys were tried.
 *
 * @param context - Context object holding `bucket`, `mediaRepository`, `systemStatsRepository` and `mediaPurgeQueue` dependencies in `context.var`.
 * @param objectKeys - Array of media storage object keys to delete.
 * @throws {Error} If media record lookup fails or key is untracked in the database.
 * @throws {Error} If the storage bucket deletion fails.
 * @throws {Error} If one or more media records fail to untrack after bucket deletion (data drift).
 * @returns A promise that resolves when all objects have been successfully deleted and untracked.
 */
export async function deleteR2Objects(
  context: DeleteR2ObjectsContext,
  objectKeys: string[]
): Promise<void> {
  const outcomes = await deleteMediaObjects(context, objectKeys)
  const errorMessages: string[] = []
  const untrackFailures: string[] = []
  for (const outcome of outcomes) {
    if (outcome.status !== 'failed') continue
    if (outcome.reason === 'tracking') untrackFailures.push(outcome.key)
    else errorMessages.push(outcome.detail)
  }
  if (untrackFailures.length > 0) {
    errorMessages.push(
      `${untrackFailures.length} media row(s) now out of sync (R2 object deleted but DB untrack/decrement failed): ${untrackFailures.join(', ')}`
    )
  }

  if (errorMessages.length > 0) {
    throw new Error(errorMessages.join('; '))
  }
}
