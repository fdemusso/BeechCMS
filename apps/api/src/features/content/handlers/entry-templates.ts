// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context, MiddlewareHandler } from 'hono'
import type { z } from 'zod'
import {
  checkEntryTemplateFields,
  checkEntryTemplateValuesForUse,
  createEntryTemplateInputSchema,
  hasPermission,
  isConfidentialBranch,
  openEntryTemplateValues,
  sealEntryTemplateValues,
  toEntryTemplateSummary,
  updateEntryTemplateInputSchema,
  validateAndSanitizeSeedPayload,
  type EntryTemplate,
  type EntryTemplatePrefill,
  type EntryTemplateRecord,
  type EntryTemplateWriteResult,
  type LocaleConfig,
  type Seed,
  type StoredEntryTemplateValues,
  type ValidationDetail,
} from '@beechcms/core'
import { publicProblem } from '../../../public/errors/problem-details'
import { resolveEffectivePermissions } from '../../../shared/rbac/effective-permissions'
import { loadLocaleConfig } from '../../../shared/localization/locale-config'
import { logActivity } from '../../../shared/services/activity-log/log-activity'
import type { DateExpressionClock } from '../../../shared/template-grammar/date-expressions'
import type { ZodJsonInput, ZodJsonRefusal } from '../../../shared/utils/zod-json'
import { CONTENT_ERRORS } from '../constants'
import type { AppEnv } from '../../../types'
import type { contentEntryBodySchema } from '../crud.schema'
import { createEntry } from './create'
import { resolveEntryTemplateExpressions } from './entry-template-expressions'
import { contentValidationProblem, normalizeBody } from './helpers'

type AppContext = Context<AppEnv>
type EntryTemplateJsonContext<S extends z.ZodType, P extends string = string> = Context<AppEnv, P, ZodJsonInput<S>>
type WriteFailure = Extract<EntryTemplateWriteResult, { ok: false }>

function seedNotFound(context: Context) {
  return publicProblem(context, { type: 'content-seed-not-found', title: 'Not Found', status: 404, detail: CONTENT_ERRORS.SEED_NOT_FOUND })
}

function templateNotFound(context: Context) {
  return publicProblem(context, { type: 'content-entry-template-not-found', title: 'Not Found', status: 404, detail: CONTENT_ERRORS.ENTRY_TEMPLATE_NOT_FOUND })
}

function invalidEntryTemplate(context: Context, detail: string | undefined) {
  return publicProblem(context, { type: 'content-invalid-entry-template', title: 'Unprocessable Entity', status: 422, detail: detail ?? CONTENT_ERRORS.INVALID_ENTRY_TEMPLATE })
}

function writeFailureProblem(context: Context, reason: WriteFailure['reason']) {
  switch (reason) {
    case 'name-taken':
      return publicProblem(context, { type: 'content-entry-template-name-taken', title: 'Conflict', status: 409, detail: CONTENT_ERRORS.ENTRY_TEMPLATE_NAME_TAKEN })
    case 'limit-reached':
      return publicProblem(context, { type: 'content-entry-template-limit-reached', title: 'Conflict', status: 409, detail: CONTENT_ERRORS.ENTRY_TEMPLATE_LIMIT_REACHED })
    case 'not-found':
      return templateNotFound(context)
  }
}

/**
 * The body of an entry template write: not JSON at all is a 400, JSON the schema refuses is a 422
 * carrying the first issue's message.
 */
export function rejectInvalidEntryTemplateBody(context: AppContext, error: z.ZodError, cause: ZodJsonRefusal) {
  if (cause === 'malformed') {
    return publicProblem(context, { type: 'content-invalid-body', title: 'Bad Request', status: 400, detail: CONTENT_ERRORS.INVALID_JSON_BODY })
  }
  return invalidEntryTemplate(context, error.issues[0]?.message)
}

/**
 * A template that does not exist for this seed answers 404 whatever the body holds, so the lookup
 * runs ahead of `zodJson`.
 */
export const requireEntryTemplate: MiddlewareHandler<AppEnv, '/:slug/entry-templates/:templateId'> = async (context, next) => {
  const slug = context.req.param('slug')
  const existing = await context.get('entryTemplateRepository').get(slug, context.req.param('templateId'))
  if (!existing) return templateNotFound(context)
  await next()
}

/** Brief rule 7: confidential values are for callers who could also create an entry with them. */
async function canReadConfidential(context: AppContext, slug: string): Promise<boolean> {
  const permissions = await resolveEffectivePermissions(context)
  return hasPermission(permissions, 'content:read', slug) && hasPermission(permissions, 'content:create', slug)
}

/** Kept as the problem helpers' own inferred types: a plain `Response` here would empty the route's `AppType` output. */
type PreparedProblem = ReturnType<typeof publicProblem> | ReturnType<typeof contentValidationProblem>

type PreparedValues =
  | { ok: true; stored: StoredEntryTemplateValues }
  | { ok: false; response: PreparedProblem }

/** The instant and zone every date expression of one request resolves against. */
async function expressionClock(context: AppContext): Promise<DateExpressionClock> {
  const { timezone } = await context.get('siteSettingsRepository').getAll()
  return { nowMs: context.get('clock').now(), timeZone: timezone }
}

/**
 * Validates alias-keyed values like an entry write (required checks off) and seals them keyed by Branch ID.
 * Date expressions are checked on a resolved copy but stored as sent.
 */
async function prepareValues(
  context: AppContext,
  seed: Seed,
  values: Record<string, unknown>,
  mayWriteConfidential: boolean,
): Promise<PreparedValues> {
  const [issue] = checkEntryTemplateFields(seed, values)
  if (issue?.code === 'unknown-field') {
    return { ok: false, response: publicProblem(context, { type: 'content-entry-template-unknown-field', title: 'Unprocessable Entity', status: 422, detail: `${CONTENT_ERRORS.ENTRY_TEMPLATE_UNKNOWN_FIELD}: '${issue.alias}'` }) }
  }
  if (issue?.code === 'restricted-field') {
    return { ok: false, response: publicProblem(context, { type: 'content-entry-template-restricted-field', title: 'Unprocessable Entity', status: 422, detail: `${CONTENT_ERRORS.ENTRY_TEMPLATE_RESTRICTED_FIELD}: '${issue.alias}'` }) }
  }

  if (!mayWriteConfidential) {
    const sendsConfidential = seed.branches.some((branch) => branch.alias in values && isConfidentialBranch(branch))
    if (sendsConfidential) {
      return { ok: false, response: publicProblem(context, { type: 'content-entry-template-confidential-forbidden', title: 'Forbidden', status: 403, detail: CONTENT_ERRORS.ENTRY_TEMPLATE_CONFIDENTIAL_FORBIDDEN }) }
    }
  }

  const resolution = resolveEntryTemplateExpressions(seed, values, await expressionClock(context))
  if (resolution.issues.length > 0) {
    return { ok: false, response: contentValidationProblem(context, resolution.issues) }
  }

  const localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)
  const validation = validateAndSanitizeSeedPayload(seed, resolution.values, {
    operation: 'update',
    allowNull: false,
    requireAtLeastOneValidField: false,
    enforceRequiredFields: false,
    idGenerator: context.get('idGenerator'),
    localeConfig,
  })
  if (validation.dangerousFields.length > 0) {
    return { ok: false, response: publicProblem(context, { type: 'content-dangerous-content', title: 'Unprocessable Entity', status: 422, detail: `Content rejected: dangerous markup detected in field '${validation.dangerousFields[0]}'` }) }
  }
  if (validation.details.length > 0) return { ok: false, response: contentValidationProblem(context, validation.details) }

  const rewrittenAsSent = Object.fromEntries(resolution.rewritten.map((alias) => [alias, values[alias]]))
  const toStore = { ...validation.data, ...rewrittenAsSent }
  return { ok: true, stored: await sealEntryTemplateValues(seed, toStore, context.get('privacyService')) }
}

/** Projects a record into the alias-keyed shape the authoring caller is allowed to see. */
async function openTemplate(
  context: AppContext,
  seed: Seed,
  record: EntryTemplateRecord,
  mayReadConfidential: boolean,
): Promise<EntryTemplate> {
  const { values, concealed } = await openEntryTemplateValues(seed, record.values, context.get('privacyService'), {
    canReadConfidential: mayReadConfidential,
    localeConfig: await loadLocaleConfig(context.get('siteSettingsRepository'), seed),
  })
  return { ...toEntryTemplateSummary(record), values, concealed }
}

/**
 * Stored entries a caller who cannot read confidential values must not erase by replacing the whole blob:
 * sealed entries and plain entries on a branch that is confidential now.
 */
function confidentialEntriesOf(seed: Seed, stored: StoredEntryTemplateValues): StoredEntryTemplateValues {
  const confidentialIds = new Set(seed.branches.filter(isConfidentialBranch).map((branch) => branch.id))
  return Object.fromEntries(
    Object.entries(stored).filter(([branchId, entry]) => 'enc' in entry || confidentialIds.has(branchId)),
  )
}

/**
 * The one place a stored template becomes values for an actor who may use it (content:read AND content:create,
 * already enforced by the route). Date expressions resolve here, and nowhere else. `issues` can only come from
 * a field whose type or format changed after save, since save refuses every other unresolvable expression.
 */
async function openEntryTemplateForUse(context: AppContext, seed: Seed, record: EntryTemplateRecord): Promise<{
  values: Record<string, unknown>
  issues: ValidationDetail[]
  localeConfig: LocaleConfig | undefined
}> {
  const localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)
  const opened = await openEntryTemplateValues(seed, record.values, context.get('privacyService'), {
    canReadConfidential: true,
    localeConfig,
  })
  const { values, issues } = resolveEntryTemplateExpressions(seed, opened.values, await expressionClock(context))
  return { values, issues, localeConfig }
}

export async function listEntryTemplatesHandler(context: Context<AppEnv, '/:slug/entry-templates'>) {
  const slug = context.req.param('slug')
  const records = await context.get('entryTemplateRepository').listBySeed(slug)
  return context.json(records.map(toEntryTemplateSummary), 200)
}

export async function getEntryTemplateHandler(context: Context<AppEnv, '/:slug/entry-templates/:templateId'>) {
  const slug = context.req.param('slug')
  const seed = context.get('getSeed')(slug)
  if (!seed) return seedNotFound(context)

  const record = await context.get('entryTemplateRepository').get(slug, context.req.param('templateId'))
  if (!record) return templateNotFound(context)
  return context.json(await openTemplate(context, seed, record, await canReadConfidential(context, slug)), 200)
}

export async function createEntryTemplateHandler(
  context: EntryTemplateJsonContext<typeof createEntryTemplateInputSchema, '/:slug/entry-templates'>,
) {
  const slug = context.req.param('slug')
  const seed = context.get('getSeed')(slug)
  if (!seed) return seedNotFound(context)
  const input = context.req.valid('json')

  const mayReadConfidential = await canReadConfidential(context, slug)
  const prepared = await prepareValues(context, seed, input.values, mayReadConfidential)
  if (!prepared.ok) return prepared.response

  const result = await context.get('entryTemplateRepository').create(
    { seedSlug: slug, name: input.name, values: prepared.stored },
    context.get('jwtPayload').sub,
  )
  if (!result.ok) return writeFailureProblem(context, result.reason)

  logActivity(context, { action: 'create', entityType: 'entry_template', entityId: result.record.id, entitySlug: slug, details: { name: result.record.name } })
  return context.json(await openTemplate(context, seed, result.record, mayReadConfidential), 201)
}

export async function updateEntryTemplateHandler(
  context: EntryTemplateJsonContext<typeof updateEntryTemplateInputSchema, '/:slug/entry-templates/:templateId'>,
) {
  const slug = context.req.param('slug')
  const seed = context.get('getSeed')(slug)
  if (!seed) return seedNotFound(context)
  const templateId = context.req.param('templateId')
  const input = context.req.valid('json')

  const repository = context.get('entryTemplateRepository')
  const mayReadConfidential = await canReadConfidential(context, slug)

  let values: StoredEntryTemplateValues | undefined
  if (input.values) {
    const prepared = await prepareValues(context, seed, input.values, mayReadConfidential)
    if (!prepared.ok) return prepared.response
    values = prepared.stored

    if (!mayReadConfidential) {
      const existing = await repository.get(slug, templateId)
      if (!existing) return templateNotFound(context)
      values = { ...confidentialEntriesOf(seed, existing.values), ...values }
    }
  }

  const result = await repository.update(slug, templateId, { name: input.name, values }, context.get('jwtPayload').sub)
  if (!result.ok) return writeFailureProblem(context, result.reason)

  logActivity(context, { action: 'update', entityType: 'entry_template', entityId: templateId, entitySlug: slug, details: { name: result.record.name } })
  return context.json(await openTemplate(context, seed, result.record, mayReadConfidential), 200)
}

export async function prefillEntryTemplateHandler(context: Context<AppEnv, '/:slug/entry-templates/:templateId/prefill'>) {
  const slug = context.req.param('slug')
  const seed = context.get('getSeed')(slug)
  if (!seed) return seedNotFound(context)

  const record = await context.get('entryTemplateRepository').get(slug, context.req.param('templateId'))
  if (!record) return templateNotFound(context)

  const opened = await openEntryTemplateForUse(context, seed, record)
  const check = checkEntryTemplateValuesForUse(seed, opened.values, {
    idGenerator: context.get('idGenerator'),
    localeConfig: opened.localeConfig,
  })
  const prefill: EntryTemplatePrefill = {
    values: check.values,
    issues: [...opened.issues, ...check.issues],
    allValuesDiscarded: Object.keys(record.values).length > 0 && Object.keys(check.values).length === 0,
  }
  return context.json(prefill, 200)
}

export async function createEntryFromTemplateHandler(
  context: Context<AppEnv, '/:slug/entry-templates/:templateId/entries', ZodJsonInput<typeof contentEntryBodySchema>>,
) {
  const slug = context.req.param('slug')
  const seed = context.get('getSeed')(slug)
  if (!seed) return seedNotFound(context)

  const record = await context.get('entryTemplateRepository').get(slug, context.req.param('templateId'))
  if (!record) return templateNotFound(context)

  const opened = await openEntryTemplateForUse(context, seed, record)
  const body = normalizeBody(context.req.valid('json'))
  const blocking = opened.issues.filter((issue) => !(issue.field.split('.')[0]! in body))
  if (blocking.length > 0) return contentValidationProblem(context, blocking)

  return createEntry(context, seed, { ...opened.values, ...body })
}

export async function deleteEntryTemplateHandler(context: Context<AppEnv, '/:slug/entry-templates/:templateId'>) {
  const slug = context.req.param('slug')
  const templateId = context.req.param('templateId')

  const repository = context.get('entryTemplateRepository')
  const existing = await repository.get(slug, templateId)
  if (!existing) return templateNotFound(context)

  if (!(await repository.remove(slug, templateId))) return templateNotFound(context)
  logActivity(context, { action: 'delete', entityType: 'entry_template', entityId: templateId, entitySlug: slug, details: { name: existing.name } })
  return context.body(null, 204)
}
