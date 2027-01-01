// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'

// ──────────────────────────────────────────────────────────────────────────────
// FK / SQLite error detection
// ──────────────────────────────────────────────────────────────────────────────

type FkViolationKind = 'relation-in-use' | 'relation-target-not-found' | 'foreign-key-violation'

function isFkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  // D1 surfaces the error in .message
  if (/FOREIGN KEY constraint failed/i.test(error.message)) return true
  // Some runtimes expose cause.code
  const cause = (error as { cause?: { code?: string } }).cause
  if (cause?.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return true
  return false
}

/**
 * Classify a SQLite FK error by HTTP method.
 * - DELETE  → the referenced row is still used → relation-in-use
 * - POST/PUT/PATCH → referenced parent does not exist → relation-target-not-found
 * - anything else → generic foreign-key-violation
 */
function classifyFkError(method: string): FkViolationKind {
  const m = method.toUpperCase()
  if (m === 'DELETE') return 'relation-in-use'
  if (m === 'POST' || m === 'PUT' || m === 'PATCH') return 'relation-target-not-found'
  return 'foreign-key-violation'
}

const FK_PROBLEM: Record<FkViolationKind, { title: string; status: 409 | 422; detail: string }> = {
  'relation-in-use': {
    title: 'Relation In Use',
    status: 409,
    detail: 'The record cannot be deleted because it is referenced by one or more related entries.',
  },
  'relation-target-not-found': {
    title: 'Relation Target Not Found',
    status: 422,
    detail: 'The provided relation id does not match any existing record in the referenced collection.',
  },
  'foreign-key-violation': {
    title: 'Foreign Key Violation',
    status: 409,
    detail: 'The operation violates a referential integrity constraint.',
  },
}

/**
 * Returns a Problem+JSON response when the error is a SQLite FK violation,
 * or null when the error is unrelated (let the caller handle it). The return type is inferred,
 * like `publicProblem`'s, so a handler that returns it keeps its route types.
 *
 * @param c       Hono context
 * @param error   The caught error
 * @param method  HTTP method of the current request (e.g. 'DELETE', 'POST')
 */
export function fkProblemOrNull(c: Context, error: unknown, method: string) {
  if (!isFkError(error)) return null
  return fkProblem(c, classifyFkError(method))
}

/** The answer for a relation id the caller may not name, the same as for one the database does not hold. */
export function relationTargetNotFoundProblem(c: Context) {
  return fkProblem(c, 'relation-target-not-found')
}

function fkProblem(c: Context, kind: FkViolationKind) {
  const meta = FK_PROBLEM[kind]
  return publicProblem(c, {
    type: `https://beechcms.dev/problems/${kind}`,
    title: meta.title,
    status: meta.status,
    detail: meta.detail,
  })
}

interface PublicProblemDetailItem {
  field: string
  expected: string
  received: string
  message: string
  /** `relation-in-use` only: how many of the referencing entries are live and how many in the Trash. */
  references?: { active: number; trashed: number }
}

type PublicProblemStatus = 400 | 401 | 403 | 404 | 405 | 409 | 413 | 422 | 428 | 429 | 500 | 501 | 503

type PublicProblemInput<S extends PublicProblemStatus = PublicProblemStatus> = {
  type: string
  title: string
  status: S
  detail: string
  errors?: PublicProblemDetailItem[]
  headers?: Record<string, string>
}

/**
 * TODO: UPDATE DOMAIN ONCE REGISTERED
 * Currently uses 'beechcms.dev' as a placeholder. 
 * When a real domain is registered for BeechCMS, update the URL below 
 * to point to the official API error documentation (RFC 9457).
 */
function normalizeProblemType(type: string): string {
  if (type.startsWith('http://') || type.startsWith('https://')) {
    return type
  }
  return `https://beechcms.dev/problems/${type}`
}

/** D1 sheds load with this message when one database exceeds its resource budget in a 10 s window. */
export function isD1OverloadError(error: unknown): boolean {
  return error instanceof Error && /D1 DB is overloaded/i.test(error.message)
}

/** 503 + Retry-After so a client or CDN can tell transient overload from a bug. The raw D1 message stays out of the body. */
export function serviceOverloadedProblem(c: Context) {
  return publicProblem(c, {
    type: 'service-overloaded',
    title: 'Service Unavailable',
    status: 503,
    detail: 'The service is temporarily overloaded. Retry shortly.',
    headers: { 'Retry-After': '5' },
  })
}

const MESSAGE_EXPOSING_ENVS = new Set(['development', 'test'])

/**
 * Detail for an unexpected 500. The raw exception message is exposed only for explicit
 * local environments; an omitted or unrecognised ENV (e.g. `staging`) stays redacted.
 */
export function internalErrorDetail(env: { ENV?: string }, error: unknown): string {
  if (env.ENV !== undefined && MESSAGE_EXPOSING_ENVS.has(env.ENV) && error instanceof Error) return error.message
  return 'An unexpected error occurred.'
}

/**
 * Restituisce errori API in formato Problem Details (RFC 9457).
 *
 * The return type is inferred on purpose, not annotated `Response`: a plain `Response` in a
 * handler's return union absorbs the typed variants next to it, and the route then reaches
 * `AppType` with an empty output. The status stays a literal for the same reason.
 */
export function publicProblem<S extends PublicProblemStatus>(c: Context, input: PublicProblemInput<S>) {
  const body: Record<string, unknown> = {
    type: normalizeProblemType(input.type),
    title: input.title,
    status: input.status,
    detail: input.detail,
    instance: c.req.path,
  }
  if (input.errors && input.errors.length > 0) {
    body.errors = input.errors
  }
  return c.json(body, input.status, {
    'Content-Type': 'application/problem+json',
    ...input.headers,
  })
}

/** 409 for a request whose `Idempotency-Key` is held by one that has not finished. */
export function idempotencyInProgressProblem(c: Context, retryAfterSeconds: number) {
  return publicProblem(c, {
    type: 'idempotency-in-progress',
    title: 'Conflict',
    status: 409,
    detail: 'A request with this Idempotency-Key is still being processed. Retry shortly.',
    headers: { 'Retry-After': String(retryAfterSeconds) },
  })
}

/** 503 for the Time-Trap routes while PUBLIC_TIME_TRAP_SECRET is unset: no key means no trustworthy token. */
/**
 * The single answer for an unknown seed and for a seed the public API does not expose, so the status and
 * the body never tell a caller holding only a key which private seeds exist. It lists no other slug.
 */
export function publicSeedNotFoundProblem(c: Context, seedSlug: string) {
  return publicProblem(c, { type: 'seed-not-found', title: 'Seed Not Found', status: 404, detail: `Content type '${seedSlug}' not found.` })
}

export function timeTrapNotConfiguredProblem(c: Context): Response {
  return publicProblem(c, {
    type: 'time-trap-not-configured',
    title: 'Service Unavailable',
    status: 503,
    detail: 'Time-Trap is not configured. Set PUBLIC_TIME_TRAP_SECRET (wrangler secret or .dev.vars).',
  })
}

/**
 * 409 body for a `policies.unique` violation. It names the field and never the value: anonymous callers get
 * this answer too.
 */
export function unreadableFieldProblem({ seed, entryId, alias }: { seed: string; entryId: string; alias: string }) {
  const message = `Field '${alias}' of entry '${entryId}' in '${seed}' cannot be read: its stored value cannot be decrypted.`
  return {
    type: 'content-unreadable-field',
    title: 'Internal Server Error',
    status: 500 as const,
    detail: message,
    errors: [{ field: alias, expected: 'readable', received: 'unreadable', message }],
  }
}

export function uniqueConflictProblem(field: string) {
  const message = `Another entry already has this value for '${field}'.`
  return {
    type: 'content-unique-conflict',
    title: 'Conflict',
    status: 409 as const,
    detail: message,
    errors: [{ field, expected: 'unique', received: 'duplicate', message }],
  }
}
