// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Context } from 'hono'
import type { ZodJsonInput } from '../../../shared/utils/zod-json'
import type { contentEntryBodySchema } from '../crud.schema'
import {
  slugify,
  isValidContentStatus,
  validateAndSanitizeSeedPayload,
  resolvePolicies,
  localizedAliasesIn,
  mergeLocalizedFields,
  resolveLocalizedFields,
  ambiguousRowIssues,
  mergedCompositeIssues,
  clearedRequiredColumnIssues
} from '@beechcms/core'
import { applyPrivacy, PrivacyPolicyError } from '../../../shared/policies/apply-policies'
import { publicProblem } from '../../../public/errors/problem-details'
import {
  normalizeBody,
  resolveIfMatch,
  contentValidationProblem,
  logContentActivity,
  dispatchContentAutomation,
  handleContentDatabaseError
} from './helpers'
import { CONTENT_ERRORS } from '../constants'
import { cleanStr } from '../../../shared/utils/query-utils'
import { loadLocaleConfig } from '../../../shared/localization/locale-config'
import { AppEnv } from '../../../types'
import { visibleLabels } from '../../../shared/policies/query-policies'



/** A body that is not JSON at all is the only refusal that happens before the handler runs. */
export function rejectInvalidContentBody(context: Context) {
  return publicProblem(context, { type: 'content-invalid-json', title: 'Bad Request', status: 400, detail: CONTENT_ERRORS.INVALID_JSON_BODY })
}

export async function updateHandler(context: Context<AppEnv, '/:slug/:id', ZodJsonInput<typeof contentEntryBodySchema>>) {
  const slug = context.req.param('slug')
  const id = context.req.param('id')

  const seed = context.get('getSeed')(slug)
  if (!seed) {
    return publicProblem(context, { 
      type: 'content-seed-not-found', 
      title: 'Not Found', 
      status: 404, 
      detail: CONTENT_ERRORS.SEED_NOT_FOUND 
    })
  }

  const body = normalizeBody(context.req.valid('json'))

  const ifMatch = resolveIfMatch(context, body)

  const bodyForData = { ...body }
  delete bodyForData.slug
  delete bodyForData.status
  delete bodyForData.updated_at

  try {
    const repository = context.get('repository')
    // We need current data to handle slug and status if not provided, 
    // and to verify existence.
    const current = await repository.findById(seed, id)

    const newSlug = body.slug !== undefined ? slugify(String(body.slug)) : (current.slug as string)
    // Only a status the caller sent is written: echoing the one read above would undo a concurrent publish.
    const requestedStatus = cleanStr(body.status) ?? undefined

    if (requestedStatus !== undefined && !isValidContentStatus(requestedStatus)) {
      return publicProblem(context, { 
        type: 'content-invalid-status', 
        title: 'Bad Request', 
        status: 400, 
        detail: 'Invalid status. Allowed values are: draft, review, published' 
      })
    }
    
    if (!newSlug) {
      return publicProblem(context, { 
        type: 'content-missing-slug', 
        title: 'Bad Request', 
        status: 400, 
        detail: 'Missing required field: slug' 
      })
    }

    const localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)
    let mergesLocalized = false

    const mergedData: Record<string, unknown> = Object.create(null)

    if (Object.keys(bodyForData).length > 0) {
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

      const validation = validateAndSanitizeSeedPayload(seed, bodyForData, {
        operation: 'update',
        allowNull: true,
        requireAtLeastOneValidField: true,
        enforceRequiredFields: true,
        idGenerator: context.get('idGenerator'),
        localeConfig,
      })

      if (validation.dangerousFields.length > 0) {
        return publicProblem(context, { 
          type: 'content-dangerous-content', 
          title: 'Unprocessable Entity', 
          status: 422, 
          detail: `Content rejected: dangerous markup detected in field '${validation.dangerousFields[0]}'` 
        })
      }
      
      if (validation.details.length > 0) return contentValidationProblem(context, validation.details)

      const rowIssues = ambiguousRowIssues(seed, current, bodyForData, localeConfig)
      if (rowIssues.length > 0) return contentValidationProblem(context, rowIssues)

      let privacyPatch: Record<string, unknown>
      try {
        privacyPatch = await applyPrivacy(validation.data, seed)
      } catch (error) {
        if (error instanceof PrivacyPolicyError) {
          return publicProblem(context, { 
            type: 'content-policy-not-implemented', 
            title: 'Not Implemented', 
            status: 501, 
            detail: error.message 
          })
        }
        throw error
      }

      mergesLocalized = localeConfig !== undefined && localizedAliasesIn(seed, privacyPatch).length > 0
      // A localized field is merged into its stored dictionary, never replaced: translations this
      // request does not mention survive (brief §2).
      const patch = mergeLocalizedFields(seed, current, privacyPatch, localeConfig)
      const mergedIssues = mergedCompositeIssues(seed, current, patch, localeConfig)
      if (mergedIssues.length > 0) return contentValidationProblem(context, mergedIssues)
      const clearedIssues = clearedRequiredColumnIssues(seed, current, patch)
      if (clearedIssues.length > 0) return contentValidationProblem(context, clearedIssues)
      // Pass null values to patch (patch semantics: null = clear field)
      for (const [k, v] of Object.entries(patch)) {
        if (v !== undefined) mergedData[k] = v
      }
    }

    if (newSlug !== current.slug) {
      if (await repository.existsSlug(seed, newSlug, id)) {
        return publicProblem(context, { 
          type: 'content-slug-conflict', 
          title: 'Conflict', 
          status: 409, 
          detail: CONTENT_ERRORS.SLUG_CONFLICT 
        })
      }
      // Add slug to mergedData if changed
      mergedData.slug = newSlug
    }

    const jwtPayload = context.get('jwtPayload')
    const actor = { id: jwtPayload.sub, email: jwtPayload.email }
    // The merge above is read-modify-write against `current`: without a version guard a concurrent write
    // landing in between would lose its translation silently. Fall back to the version we merged against
    // when the client sent none, turning that race into the usual 409.
    const guard = ifMatch ?? (mergesLocalized ? (current.updated_at as number) : undefined)
    await repository.update(seed, id, mergedData, requestedStatus, { actor, ifMatch: guard })

    const displayData = resolveLocalizedFields(seed, mergedData, localeConfig)
    const labels = visibleLabels(seed, displayData)
    const title = labels.title || labels.name || newSlug

    logContentActivity(context, 'update', id, slug, String(title))
    dispatchContentAutomation(context, slug, 'update', { ...current, ...mergedData, id, ...(requestedStatus ? { status: requestedStatus } : {}) })

    return context.json({ success: true }, 200)
  } catch (error) {
    return handleContentDatabaseError(context, error)
  }
}
