// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { resolveClassification, SlugConflictError, UniqueConflictError, verifyMagicBytes, verifyTimeTrapToken, sha256hex, SystemClock, isValidContentStatus, mergeLocalizedFields, resolveLocalizedFields, localizedAliasesIn } from '@beechcms/core'
import type { AntivirusScanResult, Seed } from '@beechcms/core'
import type { Context } from 'hono'
import { extractMediaKeysFromData } from '../../shared/utils/media-utils.js'
import { cleanStr } from '../../shared/utils/query-utils.js'
import { checkPublicOperation, isPubliclyExposed } from '../validation/access-policy.js'
import { authorizePublicKey, publicKeyProblem } from '../middleware/public-key-auth.js'
import { publicProblem, publicSeedNotFoundProblem, internalErrorDetail, timeTrapNotConfiguredProblem, uniqueConflictProblem } from '../errors/problem-details.js'
import { generateEntrySlug, slugify } from '../utils/slug-utils.js'
import { sanitizePublicPayload } from '../validation/sanitize.js'
import { parseIdempotencyKey, buildStoredFingerprint, parseIdempotentEntry, type IdempotentEntry } from '../validation/idempotency.js'
import { applyPrivacy, PrivacyPolicyError } from '../../shared/policies/apply-policies.js'
import { loadLocaleConfig } from '../../shared/localization/locale-config.js'
import { negotiatePublicLanguage, localizePublicEntry } from '../localization/public-language.js'
import type { AppEnv } from '../../types.js'

interface ParsedAttachment {
  filename: string
  declaredMime: string
  buffer: Uint8Array
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function pickSlug(body: Record<string, unknown>, sanitizedData: Record<string, unknown>): string {
  const explicit = Object.hasOwn(body, 'slug') ? cleanStr(body.slug) : ''
  if (explicit) return slugify(explicit)
  return generateEntrySlug({
    title: Object.hasOwn(sanitizedData, 'title') ? sanitizedData.title : undefined,
    name: Object.hasOwn(sanitizedData, 'name') ? sanitizedData.name : undefined,
  })
}

function parseBase64Data(raw: string): { mime?: string; bytes: Uint8Array } | null {
  try {
    let base64Part = raw
    let detectedMime: string | undefined
    if (raw.startsWith('data:')) {
      const commaIdx = raw.indexOf(',')
      if (commaIdx !== -1) {
        const meta = raw.slice(5, commaIdx)
        detectedMime = meta.split(';')[0]
        base64Part = raw.slice(commaIdx + 1)
      }
    }
    const binary = atob(base64Part.trim())
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return { mime: detectedMime, bytes }
  } catch {
    return null
  }
}

/** Upper bound of what `extractAttachments` can decode: every `attachments` item and every inline value of a file field. */
function countAttachments(body: Record<string, unknown>, rawData: Record<string, unknown>, seed: Seed): number {
  const listed = Array.isArray(body.attachments) ? body.attachments.length : 0
  const inline = seed.branches
    .filter((branch) => branch.type === 'file' && Object.hasOwn(rawData, branch.alias))
    .flatMap((branch) => rawData[branch.alias])
    .filter((item) => (typeof item === 'string' ? item.startsWith('data:') : item !== null && typeof item === 'object'))
  return listed + inline.length
}

function extractAttachments(body: Record<string, unknown>, rawData: Record<string, unknown> | null, seed: Seed): ParsedAttachment[] {
  const attachments: ParsedAttachment[] = []

  if (Array.isArray(body.attachments)) {
    for (const item of body.attachments) {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>
        const rawContent = (obj.data || obj.content || obj.base64) as string | undefined
        const filename = String(obj.filename || obj.name || 'attachment')
        const declaredMime = String(obj.mimeType || obj.type || obj.contentType || 'application/octet-stream')
        if (typeof rawContent === 'string') {
          const parsed = parseBase64Data(rawContent)
          if (parsed) {
            attachments.push({
              filename,
              declaredMime: obj.mimeType || obj.type || obj.contentType ? declaredMime : (parsed.mime || declaredMime),
              buffer: parsed.bytes,
            })
          }
        }
      }
    }
  }

  if (rawData) {
    for (const branch of seed.branches) {
      if (branch.type === 'file' && Object.hasOwn(rawData, branch.alias)) {
        const val = rawData[branch.alias]
        const items = Array.isArray(val) ? val : [val]
        for (const item of items) {
          if (typeof item === 'string') {
            if (item.startsWith('data:')) {
              const parsed = parseBase64Data(item)
              if (parsed) {
                attachments.push({
                  filename: `${branch.alias}-attachment`,
                  declaredMime: parsed.mime || 'application/octet-stream',
                  buffer: parsed.bytes,
                })
              }
            }
          } else if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>
            const rawContent = (obj.data || obj.content || obj.base64) as string | undefined
            const filename = String(obj.filename || obj.name || `${branch.alias}-attachment`)
            const declaredMime = String(obj.mimeType || obj.type || obj.contentType || 'application/octet-stream')
            if (typeof rawContent === 'string') {
              const parsed = parseBase64Data(rawContent)
              if (parsed) {
                attachments.push({
                  filename,
                  declaredMime: obj.mimeType || obj.type || obj.contentType ? declaredMime : (parsed.mime || declaredMime),
                  buffer: parsed.bytes,
                })
              }
            }
          }
        }
      }
    }
  }

  return attachments
}

/** Attachments of one public submission. The body limit of the route bounds their total size. */
const MAX_PUBLIC_ATTACHMENTS = 5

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

  let rawData = asRecord(body.data)
  if (!rawData && isApiKeyAuthenticated) {
    const nonDataKeys = new Set([
      'slug',
      'status',
      '_timeTrapToken',
      'attachments',
      ...DECOY_FIELDS,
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

  // Camouflage Honeypot check
  for (const decoy of DECOY_FIELDS) {
    const inBody = body[decoy]
    const inRaw = rawData && rawData[decoy]
    const val = inBody !== undefined ? inBody : inRaw
    if (val !== undefined && val !== null && val !== '') {
      context.get('activityLogger').log({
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
  // A consumed token is only acceptable on an idempotent retry; the stored response decides below.
  let tokenConsumed = false
  if (timeTrapToken) {
    tokenHash = await sha256hex(timeTrapToken)
    if (timeTrapTokenRepo) {
      tokenConsumed = await timeTrapTokenRepo.isTokenUsed(tokenHash)
      if (tokenConsumed && !idempotencyKey) {
        return publicProblem(context, {
          type: 'time-trap-replayed',
          title: 'Unprocessable Entity',
          status: 422,
          detail: 'Time-Trap token has already been used',
        })
      }
    }

    // A consumed token passed this verification when it was claimed, and its 1h window may have lapsed since.
    if (!tokenConsumed) {
      const secret = context.env.PUBLIC_TIME_TRAP_SECRET
      if (!secret) return timeTrapNotConfiguredProblem(context)
      const verification = await verifyTimeTrapToken(timeTrapToken, secret, 1.5, 3600)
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

  if (!rawData || Object.keys(rawData).length === 0) {
    return publicProblem(context, { type: 'invalid-data-object', title: 'Bad Request', status: 400, detail: "Field 'data' is required and must be a non-empty object" })
  }

  // Backend-Driven Status Management (disregard client status on unauthenticated submissions, allow on authenticated).
  // Anonymous input is untrusted, so it lands as a draft unless the seed opts in; a trusted write publishes by default.
  const defaultStatus = seed.defaultPublicStatus ?? (isApiKeyAuthenticated ? 'published' : 'draft')
  const statusValue = (isApiKeyAuthenticated && typeof body.status === 'string' && isValidContentStatus(body.status))
    ? body.status
    : defaultStatus

  // Reject internal and restricted fields on public add
  const disallowedAliases = Object.keys(rawData).filter((alias) => {
    const branch = seed.branches.find((b) => b.alias === alias)
    if (!branch) return false
    // Explicit public: false takes absolute precedence
    if (branch.policies?.public === false) return true
    // If explicitly marked public: true, allow write
    if (branch.policies?.public === true) return false
    // internal and restricted fields can never be written publicly
    const classification = resolveClassification(branch).classification
    return classification === 'internal' || classification === 'restricted'
  })
  if (disallowedAliases.length > 0) {
    return publicProblem(context, {
      type: 'sensitive-field-write',
      title: 'Unprocessable Entity',
      status: 422,
      detail: `Cannot write internal/restricted fields: ${disallowedAliases.join(', ')}`,
    })
  }

  // Counted before decoding, so a refused submission costs no decoding work.
  if (countAttachments(body, rawData, seed) > MAX_PUBLIC_ATTACHMENTS) {
    return publicProblem(context, {
      type: 'too-many-attachments',
      title: 'Payload Too Large',
      status: 413,
      detail: `A submission can carry at most ${MAX_PUBLIC_ATTACHMENTS} attachments.`,
    })
  }

  // Magic Bytes file attachment verification
  const attachments = extractAttachments(body, rawData, seed)
  for (const att of attachments) {
    const result = verifyMagicBytes(att.buffer, att.declaredMime)
    if (!result.valid) {
      return publicProblem(context, {
        type: 'invalid-file-signature',
        title: 'Bad Request',
        status: 400,
        detail: result.error || `Invalid file signature for '${att.filename}'.`,
      })
    }
  }

  const localeConfig = await loadLocaleConfig(context.get('siteSettingsRepository'), seed)

  const negotiated = localeConfig
    ? negotiatePublicLanguage({ lang: context.req.query('lang'), acceptLanguage: context.req.header('Accept-Language') }, localeConfig)
    : undefined
  if (negotiated && !negotiated.ok) {
    return publicProblem(context, { type: 'invalid-lang', title: 'Bad Request', status: 400, detail: negotiated.detail })
  }
  const language = negotiated?.ok ? negotiated.language : undefined

  const sanitized = sanitizePublicPayload(seed, rawData, { operation: 'create', allowNull: false, requireAtLeastOneValidField: true, enforceRequiredFields: true, localeConfig, idGenerator: context.get('idGenerator') })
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

  const finalSlug = pickSlug(body, displayData) || context.get('idGenerator').uuid().slice(0, 8)
  // Localized fields echo their stored (merged, compacted) value, not the raw write.
  const buildResponse = (entry: IdempotentEntry) => {
    const echoed: Record<string, unknown> = { ...entry, status: statusValue, ...sanitized.data }
    for (const alias of localizedAliasesIn(seed, sanitized.data)) echoed[alias] = privacyData[alias]
    return { success: true, ...entry, data: localizePublicEntry(seed, echoed, language), meta: { seed: seedSlug } }
  }

  const repository = context.get('repository')
  const idempotencyRepository = context.get('idempotencyRepository')

  try {
    const clock = context.get('clock') ?? SystemClock
    const now = clock.nowSeconds()
    const fingerprint = idempotencyKey ? await buildStoredFingerprint(seed, {
      seedSlug,
      statusValue,
      slug: Object.hasOwn(body, 'slug') ? cleanStr(body.slug) : null,
      data: sanitized.data,
    }, context.get('privacyService')) : ''
    const idempotencyTtl = Math.max(60, Number.parseInt(context.env.PUBLIC_IDEMPOTENCY_TTL_SECONDS ?? '86400', 10) || 86400)

    if (idempotencyKey) {
      const existing = await idempotencyRepository.lookup(idempotencyKey)
      if (existing && existing.expiresAt >= now) {
        if (existing.fingerprint !== fingerprint) {
          return publicProblem(context, { type: 'idempotency-key-conflict', title: 'Conflict', status: 409, detail: 'Idempotency-Key was already used with a different request payload.' })
        }
        const entry = parseIdempotentEntry(existing.responseBody)
        if (!entry) throw new Error('Unreadable idempotency record')
        return context.json(buildResponse(entry), 201)
      }
    }

    if (tokenConsumed) {
      return publicProblem(context, {
        type: 'time-trap-replayed',
        title: 'Unprocessable Entity',
        status: 422,
        detail: 'Time-Trap token has already been used',
      })
    }

    const id = context.get('idGenerator').uuid()

    // Atomically claim the single-use Time-Trap token immediately before content
    // creation, so no concurrent request can observe it as unused in between.
    if (timeTrapToken && timeTrapTokenRepo && tokenHash) {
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
        return publicProblem(context, {
          type: 'time-trap-replayed',
          title: 'Unprocessable Entity',
          status: 422,
          detail: 'Time-Trap token has already been used',
        })
      }
    }

    try {
      await repository.create(seed, id, finalSlug, statusValue as any, privacyData)
    } catch (error) {
      if (timeTrapToken && timeTrapTokenRepo && tokenHash) {
        await timeTrapTokenRepo.releaseToken(tokenHash)
      }
      if (error instanceof UniqueConflictError) {
        return publicProblem(context, uniqueConflictProblem(error.field))
      }
      if (error instanceof SlugConflictError) {
        return publicProblem(context, { type: 'slug-conflict', title: 'Conflict', status: 409, detail: `An entry with slug '${finalSlug}' already exists for content type '${seedSlug}'.` })
      }
      throw error
    }

    const responseBody = buildResponse({ id, slug: finalSlug })
    if (idempotencyKey) {
      await idempotencyRepository.store({ key: idempotencyKey, fingerprint, responseStatus: 201, responseBody: JSON.stringify({ id, slug: finalSlug }), expiresAt: now + idempotencyTtl })
    }

    const safeTitle = Object.hasOwn(displayData, 'title') ? displayData.title : undefined
    const safeName = Object.hasOwn(displayData, 'name') ? displayData.name : undefined
    context.get('notificationService').notify({
      title: `${seed.label}: New entry`,
      message: `A new entry ("${safeTitle || safeName || finalSlug}") has been added via the public API.`,
      type: 'success',
    })

    const title = String(safeTitle || safeName || finalSlug)

    context.get('activityLogger').log({
      action: 'create',
      entityType: 'content',
      entityId: id,
      entitySlug: finalSlug,
      details: { title },
      actor: { id: 'public', email: 'public-api@beechcms.local', name: 'Public API' },
    })

    // Background antivirus check: it only raises alerts, nothing is quarantined (#628).
    if (attachments.length > 0) {
      const av = context.get('antivirusProvider')
      if (av) {
        for (const att of attachments) {
          context.get('scheduler').waitUntil((async () => {
            let scanResult: AntivirusScanResult
            try {
              scanResult = await av.scan(att.buffer, att.filename)
            } catch (err) {
              console.error(`Antivirus scan failed for attachment ${att.filename}:`, err)
              scanResult = { status: 'error', provider: av.name, details: 'The scan failed' }
            }

            switch (scanResult.status) {
              case 'clean':
              case 'skipped':
                return
              case 'infected':
                context.get('notificationService').notify({
                  title: 'Security Alert: Infected file detected',
                  message: `Attachment '${att.filename}' submitted to seed '${seedSlug}' was infected (${scanResult.details || scanResult.threatName || 'malware detected'}).`,
                  type: 'error',
                })
                return
              case 'unknown':
              case 'error':
              default:
                // No filename: notifications can leave the account through QStash.
                context.get('notificationService').notify({
                  title: 'Attachment not verified',
                  message: `An attachment of entry '${finalSlug}' in seed '${seedSlug}' was not checked for malware (${scanResult.details || scanResult.status}). Treat it as untrusted.`,
                  type: 'warning',
                })
            }
          })())
        }
      }
    }

    context.get('scheduler').waitUntil(
      context.get('automationRunner').run({
        seedSlug,
        event: 'create',
        entry: { id, slug: finalSlug, status: statusValue, ...sanitized.data },
      })
    )

    return context.json(responseBody, 201)
  } catch (error) {
    console.error('Public add error:', error)
    return publicProblem(context, { type: 'internal-server-error', title: 'Internal Server Error', status: 500, detail: internalErrorDetail(context.env, error) })
  }
}
