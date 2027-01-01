// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Context } from 'hono'
import { UnreadableFieldError, EntryNotFoundError, SlugConflictError, HookValidationError, EntryConflictError, UniqueConflictError, EntryReferencedError, type ActivityAction, type EntryReference, type Seed } from '@beechcms/core'
import { publicProblem, fkProblemOrNull, uniqueConflictProblem, unreadableFieldProblem } from '../../../public/errors/problem-details'
import { D1BackrefRepository } from '../../../shared/db/repositories/d1-backref.repository'
import { CONTENT_ERRORS } from '../constants'
import { resolveIfMatch } from '../../../shared/utils/occ'
import { AppEnv } from '../../../types'

export { resolveIfMatch }

export function normalizeBody(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
}

export function contentValidationProblem(
  context: Context,
  details: Array<{ field: string; expected: string; received: string; message: string }>
) {
  return publicProblem(context, { 
    type: 'content-validation-failed', 
    title: 'Bad Request', 
    status: 400, 
    detail: 'Validation failed', 
    errors: details 
  })
}

/** A list or export asked to filter or sort by fields whose policies forbid it. */
export function fieldNotQueryableProblem(context: Context, operation: 'filter' | 'sort', aliases: string[]) {
  return publicProblem(context, {
    type: 'content-field-not-queryable',
    title: 'Bad Request',
    status: 400,
    detail: `The policies of these fields do not allow this operation (${operation}): ${aliases.join(', ')}`,
    errors: aliases.map((alias) => ({
      field: alias,
      expected: `policies.${operation}: true`,
      received: `policies.${operation}: false`,
      message: `Field '${alias}' cannot be used to ${operation}.`,
    })),
  })
}

export function logContentActivity(
  context: Context<AppEnv>,
  action: ActivityAction,
  id: string,
  slug: string,
  title: string,
  extraDetails?: Record<string, unknown>
) {
  const jwtPayload = context.get('jwtPayload')
  void context.get('activityLogger').log({
    action,
    entityType: 'content',
    entityId: id,
    entitySlug: slug,
    details: { title, ...extraDetails },
    actor: {
      id: jwtPayload.sub,
      email: jwtPayload.email ?? 'unknown',
      name: [jwtPayload.name, jwtPayload.surname].filter(Boolean).join(' ') || null,
    },
  })
}

export function dispatchContentAutomation(
  context: Context<AppEnv>,
  seedSlug: string,
  event: 'create' | 'update' | 'delete',
  entry: Record<string, unknown>
) {
  context.get('scheduler').waitUntil(
    context.get('automationRunner').run({
      seedSlug,
      event,
      entry,
    }),
  )
}

/**
 * A soft delete is an `UPDATE deleted_at`, so the SQLite foreign key never fires and `RESTRICT` would
 * guard only the purge. This applies the same rule up front: 409 while another active entry still
 * points at `id` through a `RESTRICT` relation, `null` when the entry is free to go to the Trash.
 */
export async function restrictedByBackrefsProblem(context: Context<AppEnv>, seed: Seed, id: string) {
  const sources = (context.get('backrefMap').get(seed.slug) ?? []).filter(source => source.restricts)
  if (sources.length === 0) return null

  const backrefRepository = context.get('backrefRepository') ?? new D1BackrefRepository(context.env.DB)
  const getSeed = context.get('getSeed')

  const blocking: EntryReference[] = []
  for (const source of sources) {
    const sourceSeed = getSeed(source.sourceSlug)
    if (!sourceSeed) continue
    const total = await backrefRepository.countActiveReferences(source, sourceSeed, id)
    if (total > 0) blocking.push({ field: `${source.sourceSlug}.${source.branchAlias}`, total, trashed: 0 })
  }
  if (blocking.length === 0) return null

  return publicProblem(context, relationInUseProblem(
    blocking,
    (summary) =>
      `The record cannot be moved to the Trash because active entries still reference it: ${summary}. ` +
      'Point them to another record or move them to the Trash first, then try again.',
  ))
}

function relationInUseProblem(references: EntryReference[], detail: (summary: string) => string) {
  return {
    type: 'relation-in-use',
    title: 'Relation In Use',
    status: 409 as const,
    detail: detail(references.map(({ field, total }) => `${total} in '${field}'`).join(', ')),
    errors: references.map(({ field, total, trashed }) => ({
      field,
      expected: '0 referencing entries',
      received: `${total} referencing entries`,
      message: `${total} entries in '${field}' still reference this record (${trashed} in the Trash).`,
      references: { active: total - trashed, trashed },
    })),
  }
}

/** The 409 body for an entry that cannot be erased while other rows point to it. */
export function referencedEntryProblem(references: EntryReference[]) {
  return relationInUseProblem(
    references,
    (summary) =>
      `The record cannot be deleted permanently because entries still reference it: ${summary}. ` +
      'Point them to another record or delete them permanently (trashed entries count too), then try again.',
  )
}

export function handleContentDatabaseError(context: Context<AppEnv>, error: unknown) {
  if (error instanceof EntryReferencedError) {
    return publicProblem(context, referencedEntryProblem(error.references))
  }
  if (error instanceof EntryNotFoundError) {
    return publicProblem(context, { 
      type: 'content-not-found', 
      title: 'Not Found', 
      status: 404, 
      detail: CONTENT_ERRORS.NOT_FOUND 
    })
  }
  if (error instanceof SlugConflictError) {
    return publicProblem(context, {
      type: 'content-slug-conflict',
      title: 'Conflict',
      status: 409,
      detail: CONTENT_ERRORS.SLUG_CONFLICT,
    })
  }
  if (error instanceof UnreadableFieldError) {
    return publicProblem(context, unreadableFieldProblem(error))
  }
  if (error instanceof UniqueConflictError) {
    return publicProblem(context, uniqueConflictProblem(error.field))
  }
  if (error instanceof EntryConflictError) {
    return publicProblem(context, {
      type: 'content-update-conflict',
      title: 'Conflict',
      status: 409,
      detail: CONTENT_ERRORS.UPDATE_CONFLICT,
    })
  }

  if (error instanceof HookValidationError) {
    return publicProblem(context, {
      type: 'content-hook-validation-failed',
      title: 'Unprocessable Entity',
      status: 422,
      detail: error.message,
      errors: (error.fields ?? []).map(f => ({ field: f.field, expected: '', received: '', message: f.message })),
    })
  }


  const fkResponse = fkProblemOrNull(context, error, context.req.method)
  if (fkResponse) return fkResponse

  console.error('Content database error:', error)
  return publicProblem(context, {
    type: 'content-database-error',
    title: 'Internal Server Error',
    status: 500,
    detail: CONTENT_ERRORS.DATABASE_ERROR,
  })
}
