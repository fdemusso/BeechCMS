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
  mergeLocalizedFields,
  resolveLocalizedFields,
  type Seed
} from '@beechcms/core'
import { applyPrivacy, PrivacyPolicyError } from '../../../shared/policies/apply-policies'
import { publicProblem } from '../../../public/errors/problem-details'
import {
  normalizeBody,
  contentValidationProblem,
  logContentActivity,
  dispatchContentAutomation,
  handleContentDatabaseError
} from './helpers'
import { CONTENT_ERRORS } from '../constants'
import { cleanStr } from '../../../shared/utils/query-utils'
import { loadLocaleConfig } from '../../../shared/localization/locale-config'
import { AppEnv } from '../../../types'



export async function createHandler(context: Context<AppEnv, '/:slug', ZodJsonInput<typeof contentEntryBodySchema>>) {
  const slug = context.req.param('slug')

  const seed = context.get('getSeed')(slug)
  if (!seed) {
    return publicProblem(context, { 
      type: 'content-seed-not-found', 
      title: 'Not Found', 
      status: 404, 
      detail: CONTENT_ERRORS.SEED_NOT_FOUND 
    })
  }

  return createEntry(context, seed, normalizeBody(context.req.valid('json')))
}

/**
 * Creates one entry of `seed` from an entry write body (alias-keyed fields plus the envelope keys `slug`
 * and `status`): validation, privacy, localization, persistence, activity and automation. The one path
 * behind `POST /:slug` and `POST /:slug/entry-templates/:templateId/entries`.
 */
export async function createEntry(context: Context<AppEnv>, seed: Seed, body: Record<string, unknown>) {
  const entrySlug = body.slug ? slugify(String(body.slug)) : null
  const status = cleanStr(body.status) ?? 'draft'
  if (!isValidContentStatus(status)) {
    return publicProblem(context, { 
      type: 'content-invalid-status', 
      title: 'Bad Request', 
      status: 400, 
      detail: 'Invalid status. Allowed values are: draft, review, published' 
    })
  }

  const bodyForData = { ...body }
  delete bodyForData.slug
  delete bodyForData.status

  const localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)
  const validation = validateAndSanitizeSeedPayload(seed, bodyForData, {
    operation: 'create',
    allowNull: false,
    requireAtLeastOneValidField: true,
    enforceRequiredFields: true,
    idGenerator: context.get('idGenerator'),
    localeConfig,
    applyDefaults: true,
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

  let privacyData: Record<string, unknown>
  try {
    privacyData = await applyPrivacy(validation.data, seed)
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

  // Compacts each localized patch into the dictionary that is stored (null entries dropped), so the
  // automation payload below carries exactly what was persisted.
  privacyData = mergeLocalizedFields(seed, null, privacyData, localeConfig)
  // Slug and activity title need one string per field, never a dictionary ("object-object").
  const displayData = resolveLocalizedFields(seed, privacyData, localeConfig)

  const id = context.get('idGenerator').uuid()
  let finalSlug = entrySlug
  if (!finalSlug) {
    const fallbackSource = displayData[seed.displayNameAlias ?? 'title'] || displayData.title || displayData.name || id
    finalSlug = slugify(String(fallbackSource))
  }

  try {
    const repository = context.get('repository')
    const jwtPayload = context.get('jwtPayload')
    const actor = { id: jwtPayload.sub, email: jwtPayload.email }
    await repository.create(seed, id, finalSlug, status, privacyData, { actor })

    const title = displayData.title || displayData.name || finalSlug

    logContentActivity(context, 'create', id, seed.slug, String(title))
    dispatchContentAutomation(context, seed.slug, 'create', { id, slug: finalSlug, status, ...privacyData })

    return context.json({ id }, 201)
  } catch (error) {
    return handleContentDatabaseError(context, error)
  }
}
