// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isPublicAddWritable, deriveEntrySlug, MAX_SLUG_LENGTH, SlugConflictError, UniqueConflictError, verifyTimeTrapToken, sha256hex, isValidContentStatus, mergeLocalizedFields, resolveLocalizedFields, fromTrashedSlug, IDEMPOTENCY_IN_PROGRESS_STATUS, EntryNotFoundError } from '@beechcms/core'
import type { ContentRepository, IIdGenerator, Seed } from '@beechcms/core'
import type { Context } from 'hono'
import { extractMediaKeysFromData } from '../../shared/utils/media-utils.js'
import { cleanStr } from '../../shared/utils/query-utils.js'
import { checkPublicOperation, isPubliclyExposed } from '../validation/access-policy.js'
import { authorizePublicKey, publicKeyProblem } from '../middleware/public-key-auth.js'
import { publicProblem, publicSeedNotFoundProblem, internalErrorDetail, timeTrapNotConfiguredProblem, uniqueConflictProblem, fkProblemOrNull, idempotencyInProgressProblem, relationTargetNotFoundProblem } from '../errors/problem-details.js'
import { slugify } from '../utils/slug-utils.js'
import { sanitizePublicPayload } from '../validation/sanitize.js'
import { namesOnlyPublicTargets } from '../validation/relation-targets.js'
import { parseIdempotencyKey, buildStoredFingerprint, parseIdempotentEntry, withoutMintedRowIds, IDEMPOTENCY_STALE_SECONDS, IDEMPOTENCY_RETRY_AFTER_SECONDS, type IdempotentEntry } from '../validation/idempotency.js'
import { visibleLabels } from '../../shared/policies/query-policies.js'
import { applyPrivacy, PrivacyPolicyError } from '../../shared/policies/apply-policies.js'
import { loadLocaleConfig } from '../../shared/localization/locale-config.js'
import { negotiatePublicLanguage } from '../localization/public-language.js'
import { toFlatPublicEntry } from '../query/entry-projection.js'
import type { AppEnv } from '../../types.js'

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/** Tries at a slug the server chose, before the conflict is reported. */
const MAX_SLUG_ATTEMPTS = 3

function withSuffix(slug: string, suffix: string): string {
  return `${slug.slice(0, MAX_SLUG_LENGTH - suffix.length - 1).replace(/-+$/, '')}-${suffix}`
}

/**
 * Inserts the entry and returns the slug it got. A taken slug the server chose gets a random suffix; a taken
 * slug the caller chose is a conflict, and `SlugConflictError` is thrown.
 */
async function insertEntry(
  repository: ContentRepository,
  ids: IIdGenerator,
  entry: { seed: Seed; id: string; slug: string; status: string; data: Record<string, unknown> },
  chosenByCaller: boolean,
): Promise<string> {
  for (let attempt = 1, slug = entry.slug; ; attempt++) {
    try {
      await repository.create(entry.seed, entry.id, slug, entry.status, entry.data)
      return slug
    } catch (error) {
      if (!(error instanceof SlugConflictError) || chosenByCaller || attempt === MAX_SLUG_ATTEMPTS) throw error
      slug = withSuffix(entry.slug, ids.uuid().slice(0, 8))
    }
  }
}

function isInlineFile(item: unknown): boolean {
  if (typeof item === 'string') return item.startsWith('data:')
  const record = asRecord(item)
  return record !== null && [record.data, record.content, record.base64].some((value) => typeof value === 'string')
}

/**
 * Whether the submission carries file content: an `attachments` value, or a data URL or base64 object in a file
 * field. This route stores no file (#628), so it refuses the submission instead of accepting it and dropping it.
 */
function carriesFileContent(body: Record<string, unknown>, rawData: Record<string, unknown>, seed: Seed): boolean {
  const listed = body.attachments
  if (listed !== undefined && listed !== null && !(Array.isArray(listed) && listed.length === 0)) return true
  return seed.branches
    .filter((branch) => branch.type === 'file' && Object.hasOwn(rawData, branch.alias))
    .flatMap((branch) => rawData[branch.alias])
    .some(isInlineFile)
}

/** A step the answer does not depend on: a failure is logged, and neither changes the answer nor skips the next step. */
async function bestEffort(step: string, run: () => unknown): Promise<void> {
  try {
    await run()
  } catch (error) {
    console.error(`Public add: ${step} failed:`, error)
  }
}

function timeTrapReplayedProblem(context: Context<AppEnv>) {
  return publicProblem(context, {
    type: 'time-trap-replayed',
    title: 'Unprocessable Entity',
    status: 422,
    detail: 'Time-Trap token has already been used',
  })
}

const DECOY_FIELDS = ['fax_number', 'website_url', 'middle_name', 'secondary_phone', '_gotcha', 'honeypot']

export async function publicAddHandler(context: Context<AppEnv>) {
  const seedSlug = context.req.param('seed') ?? ''
  const seed = context.get('getSeed')(seedSlug)
  if (!seed || !isPubliclyExposed(seed)) {
    return publicSeedNotFoundProblem(context, seedSlug)
  }

  // Authenticate API key if provided; an absent or blank key is an anonymous submission
  const providedKey = context.req.header('X-API-Key')
  let isApiKeyAuthenticated = false
  if (providedKey?.trim()) {
    const decision = authorizePublicKey({ method: 'POST', providedKey, env: context.env })
    if (!decision.ok) return publicKeyProblem(context, decision)
    isApiKeyAuthenticated = true
  }

  // allowPublicPost opens anonymous submissions only; a secret-key write is trusted and never depends on it
  if (!isApiKeyAuthenticated) {
    const access = checkPublicOperation(seed, 'add')
    if (!access.ok) {
      return publicProblem(context, { type: 'operation-not-allowed', title: access.error.error, status: 403, detail: access.error.message })
    }
  }

  const allowedOrigins = context.env.ALLOWED_ORIGINS?.split(',').map(o => o.trim()).filter(Boolean)
  const origin = context.req.header('Origin') || context.req.header('Referer')
  if (allowedOrigins && allowedOrigins.length > 0 && origin) {
    let originHost = origin
    try {
      originHost = new URL(origin).origin
    } catch {
      // Keep raw origin string if URL parsing fails
    }
    if (!allowedOrigins.includes(originHost)) {
      return publicProblem(context, {
        type: 'forbidden-origin',
        title: 'Forbidden',
        status: 403,
        detail: `Requests from origin '${originHost}' are not allowed.`,
      })
    }
  }

  let body: Record<string, unknown>
  try {
    const parsed = await context.req.json<unknown>()
    body = asRecord(parsed) ?? {}
  } catch {
    return publicProblem(context, { type: 'invalid-json-body', title: 'Bad Request', status: 400, detail: 'Invalid JSON body' })
  }

  // A honeypot name that the content type declares as a field is that field.
  const decoys = DECOY_FIELDS.filter((name) => !seed.branches.some((branch) => branch.alias === name))

  let rawData = asRecord(body.data)
  if (!rawData && isApiKeyAuthenticated) {
    const nonDataKeys = new Set([
      'slug',
      'status',
      '_timeTrapToken',
      'attachments',
      ...decoys,
    ])
    const candidateData: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(body)) {
      if (!nonDataKeys.has(k)) {
        candidateData[k] = v
      }
    }
    if (Object.keys(candidateData).length > 0) {
      rawData = candidateData
    }
  }

  // Time Trap verification (Mandatory for public submissions, bypassed for authenticated API key requests)
  const timeTrapToken = (typeof body._timeTrapToken === 'string' ? body._timeTrapToken : null) || context.req.header('x-time-trap')
  if (!isApiKeyAuthenticated && !timeTrapToken) {
    return publicProblem(context, {
      type: 'time-trap-missing',
      title: 'Unprocessable Entity',
      status: 422,
      detail: 'Time-Trap token is required for public form submissions',
    })
  }

  const idempotencyKey = parseIdempotencyKey(context.req.header('Idempotency-Key'))
  const timeTrapTokenRepo = context.get('timeTrapTokenRepository')
  let tokenHash: string | null = null
  // A consumed token is only acceptable on an idempotent retry; the record held under the key decides below.
  let tokenConsumed = false
  if (timeTrapToken) {
    tokenHash = await sha256hex(timeTrapToken)
    if (timeTrapTokenRepo) {
      tokenConsumed = await timeTrapTokenRepo.isTokenUsed(tokenHash)
      if (tokenConsumed && !idempotencyKey) return timeTrapReplayedProblem(context)
    }

    // A consumed token passed this verification when it was claimed, and its 1h window may have lapsed since.
    if (!tokenConsumed) {
      const secret = context.env.PUBLIC_TIME_TRAP_SECRET
      if (!secret) return timeTrapNotConfiguredProblem(context)
      const verification = await verifyTimeTrapToken(timeTrapToken, secret, context.get('clock'), 1.5, 3600)
      if (!verification.valid) {
        return publicProblem(context, {
          type: 'time-trap-violation',
          title: 'Unprocessable Entity',
          status: 422,
          detail: verification.reason || 'Invalid submission timing.',
        })
      }
    }
  }

  // Camouflage honeypot, after the time trap: a request without a valid token writes no activity-log row.
  for (const decoy of decoys) {
    const inBody = body[decoy]
    const inRaw = rawData && rawData[decoy]
    const val = inBody !== undefined ? inBody : inRaw
    if (val !== undefined && val !== null && val !== '') {
      void context.get('activityLogger').log({
        action: 'security_alert',
        entityType: 'content',
        entityId: 'honeypot_trap',
        details: { decoy, ip: context.req.header('cf-connecting-ip') || 'unknown' },
        actor: { id: 'public', email: 'bot@honeypot.local', name: 'Bot Trap' },
      })
      return publicProblem(context, {
        type: 'honeypot-triggered',
        title: 'Unprocessable Entity',
        status: 422,
        detail: 'Bot submission detected.',
      })
    }
  }

  if (!rawData || Object.keys(rawData).length === 0) {
    return publicProblem(context, { type: 'invalid-data-object', title: 'Bad Request', status: 400, detail: "Field 'data' is required and must be a non-empty object" })
  }

  // Backend-Driven Status Management (disregard client status on unauthenticated submissions, allow on authenticated).
  // Anonymous input is untrusted, so it lands as a draft unless the seed opts in; a trusted write publishes by default.
  const defaultStatus = seed.defaultPublicStatus ?? (isApiKeyAuthenticated ? 'published' : 'draft')
  const statusValue = (isApiKeyAuthenticated && typeof body.status === 'string' && isValidContentStatus(body.status))
    ? body.status
    : defaultStatus

  // A mistyped status must not fall back to a default that may publish. Anonymous callers choose no status.
  if (isApiKeyAuthenticated && Object.hasOwn(body, 'status') && !isValidContentStatus(body.status)) {
    return publicProblem(context, { type: 'invalid-status', title: 'Bad Request', status: 400, detail: 'Invalid status. Allowed values are: draft, review, published' })
  }

  // Reject internal and restricted fields on public add
  const disallowedAliases = Object.keys(rawData).filter((alias) => {
    const branch = seed.branches.find((b) => b.alias === alias)
    return branch ? !isPublicAddWritable(branch) : false
  })
  if (disallowedAliases.length > 0) {
    return publicProblem(context, {
      type: 'sensitive-field-write',
      title: 'Unprocessable Entity',
      status: 422,
      detail: `Cannot write internal/restricted fields: ${disallowedAliases.join(', ')}`,
    })
  }

  if (carriesFileContent(body, rawData, seed)) {
    return publicProblem(context, {
      type: 'attachments-not-supported',
      title: 'Bad Request',
      status: 400,
      detail: 'File uploads are not supported. Send the submission without attachments and without inline file content.',
    })
  }

  const localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)

  const negotiated = localeConfig
    ? negotiatePublicLanguage({ lang: context.req.query('lang'), acceptLanguage: context.req.header('Accept-Language') }, localeConfig)
    : undefined
  if (negotiated && !negotiated.ok) {
    return publicProblem(context, { type: 'invalid-lang', title: 'Bad Request', status: 400, detail: negotiated.detail })
  }
  const language = negotiated?.ok ? negotiated.language : undefined

  // Remembers the ids handed to repeater rows, so the request fingerprint can leave them out.
  const ids = context.get('idGenerator')
  const mintedIds = new Set<unknown>()
  const rowIds = {
    uuid: () => {
      const id = ids.uuid()
      mintedIds.add(id)
      return id
    },
    isValid: (value: unknown): value is string => ids.isValid(value),
  }
  const sanitized = sanitizePublicPayload(seed, rawData, { operation: 'create', allowNull: true, requireAtLeastOneValidField: true, enforceRequiredFields: true, localeConfig, idGenerator: rowIds })
  if (!sanitized.ok) {
    if (sanitized.status === 422) {
      return publicProblem(context, { type: sanitized.code, title: 'Unprocessable Entity', status: 422, detail: sanitized.message })
    }
    return publicProblem(context, { type: sanitized.code, title: 'Bad Request', status: 400, detail: sanitized.message, errors: sanitized.details })
  }

  // Publishing a reference makes the file readable by anyone, so only a trusted write may name a stored file.
  if (!isApiKeyAuthenticated && extractMediaKeysFromData(seed, sanitized.data).length > 0) {
    return publicProblem(context, {
      type: 'media-reference-not-allowed',
      title: 'Unprocessable Entity',
      status: 422,
      detail: 'An anonymous submission cannot reference a stored media file.',
    })
  }

  let privacyData: Record<string, unknown>
  try {
    privacyData = await applyPrivacy(sanitized.data, seed)
  } catch (error) {
    if (error instanceof PrivacyPolicyError) {
      return publicProblem(context, { type: 'policy-not-implemented', title: 'Not Implemented', status: 501, detail: error.message })
    }
    throw error
  }

  privacyData = mergeLocalizedFields(seed, null, privacyData, localeConfig)
  const displayData = resolveLocalizedFields(seed, privacyData, localeConfig)

  const labels = visibleLabels(seed, displayData)
  const requestedSlug = slugify(cleanStr(body.slug) ?? '')
  let finalSlug = requestedSlug || deriveEntrySlug(seed, displayData) || ids.uuid().slice(0, 8)
  const repository = context.get('repository')
  const idempotencyRepository = context.get('idempotencyRepository')

  // `data` is the stored entry under the public read rules, so it matches what a following read returns.
  const buildResponse = async (entry: IdempotentEntry) => {
    let data: Record<string, unknown> = { ...entry }
    try {
      data = toFlatPublicEntry(await repository.findById(seed, entry.id), seed, undefined, language)
    } catch (error) {
      // The entry was created: a 500 here would invite the caller to submit a duplicate.
      console.error('Public add: could not read back the entry:', error)
    }
    return { success: true, ...entry, data, meta: { seed: seedSlug } }
  }

  // What this request still holds while nothing is saved: given back on every such way out.
  let claimedTokenHash: string | null = null
  let reservation: { key: string; entryId: string; reservedAt: number } | null = null
  const abandon = async () => {
    const token = claimedTokenHash
    const held = reservation
    claimedTokenHash = null
    reservation = null
    if (token) await bestEffort('releasing the Time-Trap token', () => timeTrapTokenRepo.releaseToken(token))
    if (held) await bestEffort('releasing the idempotency key', () => idempotencyRepository.release(held.key, held.entryId, held.reservedAt))
  }

  try {
    // Before the key and the token are held: a refused submission leaves both usable.
    if (!isApiKeyAuthenticated && !(await namesOnlyPublicTargets(seed, sanitized.data, context.get('getSeed'), repository))) {
      return relationTargetNotFoundProblem(context)
    }

    const now = context.get('clock').nowSeconds()
    const fingerprint = idempotencyKey ? await buildStoredFingerprint(seed, {
      seedSlug,
      statusValue,
      slug: Object.hasOwn(body, 'slug') ? cleanStr(body.slug) : null,
      data: withoutMintedRowIds(sanitized.data, mintedIds),
    }, context.get('privacyService')) : ''
    const idempotencyTtl = Math.max(60, Number.parseInt(context.env.PUBLIC_IDEMPOTENCY_TTL_SECONDS ?? '86400', 10) || 86400)
    const storeCompleted = (key: string, entry: IdempotentEntry) => bestEffort('storing the idempotency record', () =>
      idempotencyRepository.store({ key, fingerprint, responseStatus: 201, responseBody: JSON.stringify(entry), expiresAt: now + idempotencyTtl }))

    let id = ids.uuid()
    // Set when an abandoned reservation is taken over: its request may have saved the entry before it stopped.
    let resumed = false

    // The key is held before anything is written, so simultaneous requests cannot both create the entry.
    if (idempotencyKey) {
      const held = await idempotencyRepository.reserve({ key: idempotencyKey, fingerprint, entryId: id, now, expiresAt: now + idempotencyTtl, staleBefore: now - IDEMPOTENCY_STALE_SECONDS })
      if (!held) {
        const existing = await idempotencyRepository.lookup(idempotencyKey)
        if (existing && existing.fingerprint !== fingerprint) {
          return publicProblem(context, { type: 'idempotency-key-conflict', title: 'Conflict', status: 409, detail: 'Idempotency-Key was already used with a different request payload.' })
        }
        // No record means its owner released it since: the retry finds the key free.
        if (!existing || existing.responseStatus === IDEMPOTENCY_IN_PROGRESS_STATUS) {
          return idempotencyInProgressProblem(context, IDEMPOTENCY_RETRY_AFTER_SECONDS)
        }
        const entry = parseIdempotentEntry(existing.responseBody)
        if (!entry) throw new Error('Unreadable idempotency record')
        return context.json(await buildResponse(entry), 201)
      }

      resumed = held.entryId !== id
      id = held.entryId
      // A taken-over reservation is kept if this read fails: releasing it would lose the id the entry may have.
      if (resumed && await repository.exists(seed, id, { trashed: 'any' })) {
        const entry = { id, slug: fromTrashedSlug(String((await repository.findById(seed, id, { trashed: 'any' })).slug)) }
        await storeCompleted(idempotencyKey, entry)
        return context.json(await buildResponse(entry), 201)
      }
      reservation = { key: idempotencyKey, entryId: id, reservedAt: now }
    }

    if (tokenConsumed) {
      if (!resumed) {
        await abandon()
        return timeTrapReplayedProblem(context)
      }
    } else if (timeTrapToken && timeTrapTokenRepo && tokenHash) {
      // Atomically claim the single-use Time-Trap token immediately before content
      // creation, so no concurrent request can observe it as unused in between.
      let t0 = now
      const parts = timeTrapToken.split('.')
      if (parts[0]?.startsWith('t0_')) {
        const parsedT0 = Number.parseInt(parts[0].slice(3), 10)
        if (Number.isFinite(parsedT0)) {
          t0 = parsedT0
        }
      }
      const claimed = await timeTrapTokenRepo.claimToken(tokenHash, now, t0 + 3600)
      if (!claimed) {
        await abandon()
        return timeTrapReplayedProblem(context)
      }
      claimedTokenHash = tokenHash
    }

    try {
      finalSlug = await insertEntry(repository, ids, { seed, id, slug: finalSlug, status: statusValue, data: privacyData }, requestedSlug !== '')
    } catch (error) {
      // `create` also runs the after-create hooks: one that throws leaves the entry saved.
      const saved = await repository.findById(seed, id, { trashed: 'any' }).catch((readError: unknown) => {
        // The entry may be there: the key stays held, so a later retry finds it under the same id.
        if (!(readError instanceof EntryNotFoundError)) reservation = null
        return null
      })
      if (!saved) {
        await abandon()
        if (error instanceof UniqueConflictError) {
          return publicProblem(context, uniqueConflictProblem(error.field))
        }
        if (error instanceof SlugConflictError) {
          return publicProblem(context, { type: 'slug-conflict', title: 'Conflict', status: 409, detail: `An entry with slug '${finalSlug}' already exists for content type '${seedSlug}'.` })
        }
        const fkResponse = fkProblemOrNull(context, error, 'POST')
        if (fkResponse) return fkResponse
        throw error
      }
      // The stored slug may carry a suffix that `insertEntry` could not return.
      finalSlug = fromTrashedSlug(String(saved.slug))
      console.error('Public add: a step failed after the entry was saved:', error)
      // The request whose reservation was taken over saved it first: it is not saved again nor announced twice.
      if (resumed && idempotencyKey) {
        await storeCompleted(idempotencyKey, { id, slug: finalSlug })
        return context.json(await buildResponse({ id, slug: finalSlug }), 201)
      }
    }
    claimedTokenHash = null
    reservation = null

    if (idempotencyKey) await storeCompleted(idempotencyKey, { id, slug: finalSlug })
    const responseBody = await buildResponse({ id, slug: finalSlug })

    // A title that is an object may have no string form, so the slug stands in for it.
    const label = labels.title || labels.name
    const title = String((typeof label !== 'object' && label) || finalSlug)
    await bestEffort('the notification', () =>
      context.get('notificationService').notify({
        title: `${seed.label}: New entry`,
        message: `A new entry ("${title}") has been added via the public API.`,
        type: 'success',
        seedSlug,
      }))

    await bestEffort('the activity log', () =>
      context.get('activityLogger').log({
        action: 'create',
        entityType: 'content',
        entityId: id,
        entitySlug: finalSlug,
        details: { title },
        actor: { id: 'public', email: 'public-api@beechcms.local', name: 'Public API' },
      }))

    await bestEffort('the automations', () =>
      context.get('scheduler').waitUntil(
        context.get('automationRunner').run({
          seedSlug,
          event: 'create',
          entry: { id, slug: finalSlug, status: statusValue, ...sanitized.data },
        })
      ))

    return context.json(responseBody, 201)
  } catch (error) {
    await abandon()
    console.error('Public add error:', error)
    return publicProblem(context, { type: 'internal-server-error', title: 'Internal Server Error', status: 500, detail: internalErrorDetail(context.env, error) })
  }
}
