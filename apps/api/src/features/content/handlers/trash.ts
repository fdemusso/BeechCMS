// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import type { z } from 'zod'
import { EntryNotFoundError, EntryReferencedError, resolveRetentionDays, type ActorContext, type EntryReference } from '@beechcms/core'
import { toEntryEnvelope } from '../../../shared/policies/apply-policies'
import { deleteR2Objects } from '../../../shared/storage/upload'
import { withoutReferencedMedia } from '../../../shared/storage/referenced-media'
import { extractMediaKeysFromData } from '../../../shared/utils/media-utils'
import { parsePositiveInt } from '../../../shared/utils/query-utils'
import type { ZodJsonInput, ZodJsonRefusal } from '../../../shared/utils/zod-json'
import type { ZodQueryInput } from '../../../shared/utils/zod-query'
import { publicProblem, uniqueConflictProblem } from '../../../public/errors/problem-details'
import { logActivity } from '../../../shared/services/activity-log/log-activity'
import { logContentActivity, dispatchContentAutomation, handleContentDatabaseError, referencedEntryProblem } from './helpers'
import { CONTENT_ERRORS } from '../constants'
import { AppEnv } from '../../../types'
import type { bulkIdsSchema, trashListQuerySchema } from '../trash.schema'
import { visibleLabels } from '../../../shared/policies/query-policies'

type BulkIdsContext<P extends string> = Context<AppEnv, P, ZodJsonInput<typeof bulkIdsSchema>>

function resolveSeedOrProblem(context: Context<AppEnv>) {
  const slug = context.req.param('slug')
  if (!slug) {
    return { problem: publicProblem(context, { type: 'content-invalid-slug', title: 'Bad Request', status: 400, detail: CONTENT_ERRORS.INVALID_SLUG_OR_ID }) }
  }
  const seed = context.get('getSeed')(slug)
  if (!seed) {
    return { problem: publicProblem(context, { type: 'content-seed-not-found', title: 'Not Found', status: 404, detail: CONTENT_ERRORS.SEED_NOT_FOUND }) }
  }
  return { slug, seed }
}

function actorFrom(context: Context<AppEnv>) {
  const jwtPayload = context.get('jwtPayload')
  return { id: jwtPayload.sub, email: jwtPayload.email }
}

/**
 * The body of a bulk restore/purge: not JSON at all is `content-invalid-json`, a well-typed `ids`
 * that is too long (the schema's only `custom` issue) is `bulk-size-exceeded`, anything else the schema refuses (missing, empty, non-string) is
 * `bulk-invalid-ids`. A size overrun alongside a bad id still reads as a bad id, as before.
 */
export function rejectInvalidBulkIds(context: Context, error: z.ZodError, cause: ZodJsonRefusal) {
  if (cause === 'malformed') {
    return publicProblem(context, { type: 'content-invalid-json', title: 'Bad Request', status: 400, detail: CONTENT_ERRORS.INVALID_JSON_BODY })
  }
  if (error.issues.every((issue) => issue.code === 'custom')) {
    return publicProblem(context, { type: 'bulk-size-exceeded', title: 'Bad Request', status: 400, detail: CONTENT_ERRORS.BULK_SIZE_EXCEEDED })
  }
  return publicProblem(context, { type: 'bulk-invalid-ids', title: 'Bad Request', status: 400, detail: 'ids must be a non-empty array of strings' })
}

function seedNotFound(context: Context) {
  return publicProblem(context, { type: 'content-seed-not-found', title: 'Not Found', status: 404, detail: CONTENT_ERRORS.SEED_NOT_FOUND })
}

export async function trashListHandler(context: Context<AppEnv, '/:slug/trash', ZodQueryInput<typeof trashListQuerySchema>>) {
  const seed = context.get('getSeed')(context.req.param('slug'))
  if (!seed) return seedNotFound(context)

  try {
    const query = context.req.valid('query')
    const page = parsePositiveInt(query.page, 1)
    const limit = Math.min(parsePositiveInt(query.limit, 25), 100)
    const offset = (page - 1) * limit

    const repository = context.get('repository')
    const { items, total } = await repository.findMany(seed, {
      trashed: 'trashed',
      pagination: { limit, offset },
      orderBy: { column: 'deleted_at', dir: 'DESC' },
    })

    // Same envelope as listHandler: the dashboard consumes one entry shape, and a branch
    // marked policies.visibility: 'masked' | 'hidden' must not become readable just because
    // the row is in the Trash.
    const jwtPayload = context.get('jwtPayload')
    const actor: ActorContext = context.get('actor') ?? {
      type: 'authenticated',
      userId: jwtPayload?.sub,
    }
    const entries = items.map((item) => toEntryEnvelope(item, seed, actor))

    // A failed settings read must fail the request: a default here would show a wrong countdown.
    const settings = await context.get('siteSettingsRepository').getAll()
    const retentionDays = resolveRetentionDays(seed, settings.trashRetentionDays)

    return context.json({ items: entries, total, page, limit, retentionDays }, 200)
  } catch (error) {
    return handleContentDatabaseError(context, error)
  }
}

export async function restoreHandler(context: Context<AppEnv, '/:slug/:id/restore'>) {
  const schemaSlug = context.req.param('slug')
  const seed = context.get('getSeed')(schemaSlug)
  if (!seed) return seedNotFound(context)
  const entryId = context.req.param('id')

  try {
    const repository = context.get('repository')
    const { row } = await repository.restore(seed, entryId, { actor: actorFrom(context) })

    const labels = visibleLabels(seed, row)
    logContentActivity(context, 'restore', entryId, schemaSlug, String(labels.title || labels.name || entryId))
    dispatchContentAutomation(context, schemaSlug, 'update', { ...row, id: entryId })

    return context.json({ success: true, slug: row.slug }, 200)
  } catch (error) {
    return handleContentDatabaseError(context, error)
  }
}

export async function bulkRestoreHandler(context: BulkIdsContext<'/:slug/trash/bulk-restore'>) {
  const seed = context.get('getSeed')(context.req.param('slug'))
  if (!seed) return seedNotFound(context)
  const { ids } = context.req.valid('json')

  const repository = context.get('repository')
  const { succeeded, failed } = await repository.bulkRestore(seed, ids, { actor: actorFrom(context) })
  if (succeeded.length > 0) {
    logActivity(context, { action: 'restore', entityType: 'content', entityId: seed.slug, entitySlug: seed.slug, details: { op: 'bulk', count: succeeded.length } })
  }

  const failedProblems = failed.map(({ id, reason }) => ({
    id,
    problem: reason.startsWith('unique-conflict:')
      ? uniqueConflictProblem(reason.slice('unique-conflict:'.length))
      : { status: reason === 'not-found' ? 404 : 500, type: reason === 'not-found' ? 'content-not-found' : 'bulk-restore-error', detail: reason },
  }))

  return context.json({ succeeded, failed: failedProblems }, 200)
}

export async function bulkPurgeHandler(context: BulkIdsContext<'/:slug/trash/bulk-purge'>) {
  const seed = context.get('getSeed')(context.req.param('slug'))
  if (!seed) return seedNotFound(context)
  const { ids } = context.req.valid('json')

  const repository = context.get('repository')
  const { succeeded, failed, rows } = await repository.bulkPurge(seed, ids, { actor: actorFrom(context) })
  if (succeeded.length > 0) {
    logActivity(context, { action: 'purge', entityType: 'content', entityId: seed.slug, entitySlug: seed.slug, details: { op: 'bulk', count: succeeded.length } })
  }

  try {
    // The guard scans after bulkPurge committed, so a file shared only among the purged rows is deleted.
    const allKeys = await withoutReferencedMedia(
      rows.flatMap((row) => extractMediaKeysFromData(seed, row)),
      context.get('mediaUsageRepository'),
    )
    if (allKeys.length > 0) await deleteR2Objects(context, allKeys)
  } catch (error) {
    if (context.env.ENV !== 'production') {
      console.warn('R2 cleanup on bulk purge failed (orphaned files):', error)
    }
  }

  const failedProblems = failed.map(({ id, reason, references }) => ({
    id,
    problem: references
      ? referencedEntryProblem(references)
      : { status: reason === 'not-found' ? 404 : 500, type: reason === 'not-found' ? 'content-not-found' : 'bulk-purge-error', detail: reason },
  }))

  return context.json({ succeeded, failed: failedProblems }, 200)
}

export async function reconcilePurgesHandler(context: Context<AppEnv>) {
  const resolved = resolveSeedOrProblem(context)
  if ('problem' in resolved) return resolved.problem
  const { seed, slug: schemaSlug } = resolved

  const query = context.req.query()
  const limit = Math.min(parsePositiveInt(query.limit, 100), 500)
  const cursor = query.cursor

  const repository = context.get('repository')
  const actor = actorFrom(context)
  const ledger = context.get('deletionLedger')
  const { events, nextCursor } = await ledger.list(schemaSlug, { limit, cursor })

  const repurged: string[] = []
  const blocked: { id: string; references: EntryReference[] }[] = []
  for (const event of events) {
    try {
      // The external log is the ONLY source of truth: a row present here was erased, so its
      // presence in D1 means a restore resurrected it. Re-erase, do not reconcile the other way.
      // A resurrected row may be live, which is why this caller alone opts out of the trashed-only default.
      await repository.purge(seed, event.entryId, { actor, trashed: 'any' })
      repurged.push(event.entryId)
    } catch (error) {
      // One entry something still points to must not stop the erasures after it.
      if (error instanceof EntryReferencedError) blocked.push({ id: event.entryId, references: error.references })
      // Already absent — the expected case on a database that was never restored.
      else if (!(error instanceof EntryNotFoundError)) throw error
    }
  }

  return context.json({ scanned: events.length, repurged, blocked, nextCursor })
}
