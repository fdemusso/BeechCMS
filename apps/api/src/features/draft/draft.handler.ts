// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { Hono, type Context } from 'hono'
import {
  validateAndSanitizeSeedPayload,
  resolvePolicies,
  EntryConflictError,
  EntryNotFoundError,
  RelationTargetNotFoundError,
  DraftConflictError,
  DraftIncompleteError,
  DraftSaveConflictError,
  ActorContext,
  localizedAliasesIn,
  mergeLocalizedFields,
  resolveLocalizedFields,
  ambiguousRowIssues,
  publishRequirementIssues,
  hasPermission,
  resolveClassification,
  type Seed,
  UniqueConflictError,
} from '@beechcms/core'
import { publicProblem, uniqueConflictProblem } from '../../public/errors/problem-details'
import { cleanStr } from '../../shared/utils/query-utils'
import { applyVisibility } from '../../shared/policies/apply-policies'
import { AppEnv } from '../../types'
import { CONTENT_ERRORS } from '../../shared/content/constants'
import { requiresAbsence, resolveIfMatch } from '../../shared/utils/occ'
import { zodJson } from '../../shared/utils/zod-json'
import { contentValidationProblem, dispatchContentAutomation, handleContentDatabaseError, logContentActivity, restrictedByBackrefsProblem } from '../content/handlers/helpers'
import { draftGuard } from './draft.middleware'
import { draftBodySchema } from './draft.schema'
import { loadLocaleConfig } from '../../shared/localization/locale-config'
import { loadDisplayLocaleConfig, resolveDisplayName } from '../../shared/localization/display-name'
import { resolveEffectivePermissions } from '../../shared/rbac/effective-permissions'
import { filterSeedsByPermission } from '../../shared/rbac/scoped-projection'
import { isQuotableBranch } from '../../shared/policies/query-policies'


// Title column is raw SQL: re-apply the detail-read visibility pipeline.
function concealedTitle(seed: Seed, title: string, id: string, actor: ActorContext): string {
  const alias = seed.displayNameAlias
  const branch = seed.branches.find((b) => b.alias === alias)
  if (!branch) return title
  if (resolveClassification(branch).storage === 'encrypt') return id
  const visible = applyVisibility({ [alias]: title }, seed, actor)
  return Object.hasOwn(visible, alias) ? String(visible[alias]) : id
}

function draftSaveConflictProblem(context: Context<AppEnv>) {
  return publicProblem(context, {
    type: 'draft-save-conflict',
    title: 'Conflict',
    status: 409,
    detail: CONTENT_ERRORS.DRAFT_SAVE_CONFLICT,
  })
}

/** Moves a never-published entry to the Trash, under the same permission and checks as its deletion. */
async function trashUnpublishedEntry(context: Context<AppEnv>, seed: Seed, id: string) {
  const repository = context.get('repository')
  const live = await repository.findById(seed, id)
  if (live.status !== 'draft') return context.json({ success: true }, 200)

  if (!hasPermission(await resolveEffectivePermissions(context), 'content:delete', seed.slug)) {
    return publicProblem(context, {
      type: 'forbidden',
      title: 'Forbidden',
      status: 403,
      detail: `Discarding an entry that was never published needs 'content:delete' on '${seed.slug}'.`,
    })
  }
  const restricted = await restrictedByBackrefsProblem(context, seed, id)
  if (restricted) return restricted

  try {
    const jwtPayload = context.get('jwtPayload')
    const { row } = await repository.softDelete(seed, id, { actor: { id: jwtPayload.sub, email: jwtPayload.email } })
    logContentActivity(context, 'trash', id, seed.slug, await liveDisplayTitle(context, seed, id, live))
    dispatchContentAutomation(context, seed.slug, 'delete', { ...row, id })
    return context.json({ success: true }, 200)
  } catch (error) {
    return handleContentDatabaseError(context, error)
  }
}

/** A body that is not JSON at all is the only refusal that happens before the handler runs. */
function rejectInvalidDraftBody(context: Context) {
  return publicProblem(context, { type: 'content-invalid-json', title: 'Bad Request', status: 400, detail: CONTENT_ERRORS.INVALID_JSON_BODY })
}

function normalizeBody(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
}

function logDraftActivity(
  context: Context<AppEnv>,
  id: string,
  slug: string,
  title: string,
  note: 'draft saved' | 'draft published' | 'draft discarded'
) {
  const actor = context.get('jwtPayload')
  const action = note === 'draft published' ? 'publish' : note === 'draft discarded' ? 'discard_draft' : 'update'
  void context.get('activityLogger').log({
    action,
    entityType: 'content',
    entityId: id,
    entitySlug: slug,
    details: { title, note },
    actor: {
      id: actor.sub,
      email: actor.email ?? 'unknown',
      name: [actor.name, actor.surname].filter(Boolean).join(' ') || null,
    },
  })
}

/** The display value as the activity log may quote it, the entry id when the field is protected or empty. */
function loggableTitle(seed: Seed, data: Record<string, unknown>, id: string): string {
  const branch = seed.branches.find((b) => b.alias === seed.displayNameAlias)
  if (branch && !isQuotableBranch(branch)) return id
  return cleanStr(data[seed.displayNameAlias]) ?? id
}

async function liveDisplayTitle(
  context: Context<AppEnv>,
  seed: Seed,
  id: string,
  row: Record<string, unknown>,
): Promise<string> {
  const localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)
  const displayData = resolveLocalizedFields(seed, row, localeConfig)
  return loggableTitle(seed, displayData, id)
}

const draftApp = new Hono<AppEnv>()
  // GET /drafts — Pending drafts across every draft-enabled seed the caller may read.
  .get('/drafts', async (context) => {
    const effective = await resolveEffectivePermissions(context)
    const seeds = filterSeedsByPermission(
      context.get('seedRegistry').draftEnabled(),
      effective,
      'content:read',
    )
    // No readable draft-enabled seed: answer with an empty list rather than handing the
    // repository an empty seed set.
    if (seeds.length === 0) return context.json([], 200)

    const repository = context.get('repository')
    const drafts = await repository.findPendingDrafts(seeds)
    const localeConfig = await loadDisplayLocaleConfig(context.get('siteSettingsRepository'), seeds)
    const jwtPayload = context.get('jwtPayload')
    const actor: ActorContext = context.get('actor') ?? {
      type: 'authenticated',
      userId: jwtPayload?.sub,
    }
    const seedsBySlug = new Map(seeds.map((seed) => [seed.slug, seed]))
    return context.json(drafts.map((draft) => {
      const seed = seedsBySlug.get(draft.seedSlug)
      if (!seed) return draft
      const title = localeConfig ? resolveDisplayName(seed, draft.title, localeConfig) : draft.title
      return { ...draft, title: concealedTitle(seed, title, draft.id, actor) }
    }), 200)
  })

  // PUT /:slug/:id/draft — Creates or overwrites the pending draft
  .put('/:slug/:id/draft', draftGuard, zodJson(draftBodySchema, rejectInvalidDraftBody), async (context) => {
    const slug = context.req.param('slug')
    const id = context.req.param('id')
    const seed = context.get('getSeed')(slug)!

    const body = normalizeBody(context.req.valid('json'))

    // Envelope keys are not seed fields: `updated_at` only feeds the OCC guard below.
    const bodyForData = { ...body }
    delete bodyForData.slug
    delete bodyForData.status
    delete bodyForData.updated_at

    const sensitiveAliases = Object.keys(bodyForData).filter((alias) => {
      const branch = seed.branches.find((b) => b.alias === alias)
      return branch != null && resolvePolicies(branch).privacy === 'hash'
    })
  
    if (sensitiveAliases.length > 0) {
      return publicProblem(context, { 
        type: 'content-sensitive-field-edit', 
        title: 'Unprocessable Entity', 
        status: 422, 
        detail: `${CONTENT_ERRORS.SENSITIVE_FIELD_EDIT}: ${sensitiveAliases.join(', ')}` 
      })
    }

    const localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)
    const validation = validateAndSanitizeSeedPayload(seed, bodyForData, {
      operation: 'update',
      allowNull: true,
      requireAtLeastOneValidField: true,
      enforceRequiredFields: false,
      idGenerator: context.get('idGenerator'),
      localeConfig,
    })
  
    if (validation.dangerousFields.length > 0) {
      return publicProblem(context, { 
        type: 'content-dangerous-content', 
        title: 'Unprocessable Entity', 
        status: 422, 
        detail: `Dangerous markup in field '${validation.dangerousFields[0]}'` 
      })
    }
  
    if (validation.details.length > 0) {
      return publicProblem(context, { 
        type: 'content-validation-failed', 
        title: 'Bad Request', 
        status: 400, 
        detail: 'Validation failed', 
        errors: validation.details 
      })
    }

    const repository = context.get('repository')
    let onlyIfAbsent = requiresAbsence(context)
    let guard = onlyIfAbsent ? undefined : resolveIfMatch(context, body)
    let draftData = validation.data
    if (localeConfig && localizedAliasesIn(seed, validation.data).length > 0) {
      // publishDraft copies each touched column over the live row, so the draft must hold the complete
      // dictionary: base it on the pending draft value when this field was already drafted, else on live.
      const [pending, live] = await Promise.all([
        repository.getVersionedDraft(seed, id),
        repository.findById(seed, id),
      ])
      const base = { ...live, ...(pending?.data ?? {}) }
      const rowIssues = ambiguousRowIssues(seed, base, bodyForData, localeConfig)
      if (rowIssues.length > 0) {
        return publicProblem(context, {
          type: 'content-validation-failed',
          title: 'Bad Request',
          status: 400,
          detail: 'Validation failed',
          errors: rowIssues
        })
      }
      draftData = mergeLocalizedFields(seed, base, validation.data, localeConfig)
      // This is a read-modify-write against `pending`: without a version guard, a concurrent draft
      // save landing in between would lose its translation silently. Fall back to what we merged
      // against when the client sent no explicit guard, turning that race into a 409.
      if (guard === undefined && !onlyIfAbsent) {
        if (pending) guard = pending.updatedAt
        else onlyIfAbsent = true
      }
    }

    let version: number
    try {
      version = await repository.saveDraft(seed, id, draftData, { ifMatch: guard, onlyIfAbsent })
    } catch (error) {
      if (error instanceof DraftSaveConflictError) return draftSaveConflictProblem(context)
      throw error
    }

    const displayData = resolveLocalizedFields(seed, draftData, localeConfig)
    logDraftActivity(context, id, slug, loggableTitle(seed, displayData, id), 'draft saved')

    return context.json({ success: true, updated_at: version }, 200)
  })

  // GET /:slug/:id/draft — Retrieves the pending draft
  .get('/:slug/:id/draft', draftGuard, async (context) => {
    const slug = context.req.param('slug')
    const id = context.req.param('id')
    const seed = context.get('getSeed')(slug)!

    const repository = context.get('repository')
    const draft = await repository.getVersionedDraft(seed, id)

    if (!draft) {
      return publicProblem(context, { 
        type: 'draft-not-found', 
        title: 'Not Found', 
        status: 404, 
        detail: 'No pending draft for this entry' 
      })
    }

    const jwtPayload = context.get('jwtPayload')
    const actor: ActorContext = context.get('actor') ?? {
      type: 'authenticated',
      userId: jwtPayload?.sub,
    }

    return context.json({ data: applyVisibility(draft.data, seed, actor), updated_at: draft.updatedAt }, 200)
  })

  // POST /:slug/:id/draft/publish — Atomically promotes draft to live
  .post('/:slug/:id/draft/publish', draftGuard, async (context) => {
    const slug = context.req.param('slug')
    const id = context.req.param('id')
    const seed = context.get('getSeed')(slug)!

    const repository = context.get('repository')

    const localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)
    const check = async (draft: Record<string, unknown> | null) => {
      const live = await repository.findById(seed, id)
      const issues = publishRequirementIssues(seed, { live, draft, isPublished: live.status === 'published' }, localeConfig)
      if (issues.length > 0) throw new DraftIncompleteError(issues)
    }

    try {
      await repository.publishDraft(seed, id, { check, ifMatch: resolveIfMatch(context, {}) })
    } catch (err) {
      if (err instanceof DraftIncompleteError) return contentValidationProblem(context, [...err.issues])
      if (err instanceof DraftConflictError) {
        return publicProblem(context, {
          type: 'draft-publish-conflict',
          title: 'Conflict',
          status: 409,
          detail:
            'The live entry was modified after this draft was created. Discard the draft and ' +
            're-open the entry to start from the current version.',
        })
      }
      if (err instanceof DraftSaveConflictError) return draftSaveConflictProblem(context)
      if (err instanceof EntryConflictError) return handleContentDatabaseError(context, err)
      if (err instanceof UniqueConflictError) {
        return publicProblem(context, uniqueConflictProblem(err.field))
      }
      if (err instanceof EntryNotFoundError) {
        return publicProblem(context, {
          type: 'draft-not-found',
          title: 'Not Found',
          status: 404,
          detail: 'No pending draft to publish'
        })
      }
      if (err instanceof RelationTargetNotFoundError) {
        return publicProblem(context, {
          type: 'relation-target-not-found',
          title: 'Relation Target Not Found',
          status: 422,
          detail: `Field '${err.alias}' references '${err.targetSeed}' id='${err.value}' which does not exist or is in the Trash`,
        })
      }
      throw err
    }

    // Promoting a draft is an update of the live entry: same audit title and automation event.
    const live = await repository.findById(seed, id)
    logDraftActivity(context, id, slug, await liveDisplayTitle(context, seed, id, live), 'draft published')
    dispatchContentAutomation(context, slug, 'update', { ...live, id })

    return context.json({ success: true }, 200)
  })

  // DELETE /:slug/:id/draft — Discards the pending draft
  .delete('/:slug/:id/draft', draftGuard, async (context) => {
    const slug = context.req.param('slug')
    const id = context.req.param('id')
    const seed = context.get('getSeed')(slug)!

    const repository = context.get('repository')
    const discarded = await repository.deleteDraft(seed, id)
    // Without a pending draft, discarding an entry that was never published removes the entry itself.
    if (!discarded) return trashUnpublishedEntry(context, seed, id)

    const live = await repository.findById(seed, id)
    logDraftActivity(context, id, slug, await liveDisplayTitle(context, seed, id, live), 'draft discarded')

    return context.json({ success: true }, 200)
  })

export { draftApp }
