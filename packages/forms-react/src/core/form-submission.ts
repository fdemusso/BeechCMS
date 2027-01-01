// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { FormSeedSchema } from '../types.js'
import { isFormFieldVisible } from './form-validation.js'
import { publicSeedUrl } from './public-url.js'

/** Normalizes a form value to the `string[]` a `tags` branch is written as. */
function toTagsArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (value === undefined || value === null || value === '') return []
  return [value]
}

/** The entry data a form submits: fields hidden by their condition are left out. */
export function buildSubmissionData(
  schema: FormSeedSchema | null,
  values: Record<string, unknown>
): Record<string, unknown> {
  const data: Record<string, unknown> = {}
  for (const [field, value] of Object.entries(values)) {
    if (!isFormFieldVisible(schema, field, values)) continue
    const isArrayBranch = schema?.branches.find((b) => b.alias === field)?.arrayValue === true
    data[field] = isArrayBranch ? toTagsArray(value) : value
  }
  return data
}

/** What the server answered. `body` is `null` when it is not JSON. */
export interface SubmissionResponse {
  ok: boolean
  status: number
  body: any
}

/** Posts an entry to the public add route. Rejects only when no answer came back. */
export async function postSubmission(
  target: { baseUrl: string; apiKey: string; seedSlug: string },
  data: Record<string, unknown>,
  timeTrapToken: string | null
): Promise<SubmissionResponse> {
  const response = await fetch(publicSeedUrl(target.baseUrl, target.seedSlug, 'add'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(target.apiKey ? { 'X-API-Key': target.apiKey } : {}),
      ...(timeTrapToken ? { 'x-time-trap': timeTrapToken } : {}),
    },
    body: JSON.stringify(timeTrapToken ? { data, _timeTrapToken: timeTrapToken } : { data }),
  })
  return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) }
}

/**
 * Splits a Problem Details `errors[]` (core ValidationDetail: `{ field, message }`) into messages for
 * fields the form renders and messages for anything else.
 */
function splitServerErrors(
  errors: unknown,
  schema: FormSeedSchema | null
): { fieldErrors: Record<string, string>; unmatched: string[] } {
  const fieldErrors: Record<string, string> = {}
  const unmatched: string[] = []
  if (!Array.isArray(errors)) return { fieldErrors, unmatched }
  const aliases = new Set(schema?.branches.map((b) => b.alias))
  for (const entry of errors) {
    if (!entry || typeof entry !== 'object') continue
    const { field, message } = entry as { field?: unknown; message?: unknown }
    if (typeof message !== 'string' || !message) continue
    if (typeof field !== 'string' || !aliases.has(field)) unmatched.push(message)
    else if (!Object.hasOwn(fieldErrors, field)) fieldErrors[field] = message
  }
  return { fieldErrors, unmatched }
}

/** How a refused submission is shown. */
export interface SubmissionRejection {
  /** The problem as a whole, reported to `onError`. */
  message: string
  fieldErrors: Record<string, string>
  /** What no field can show: unmatched entries, or the whole problem when there are no entries at all. */
  banner: string | null
}

export function describeRejection(
  body: any,
  schema: FormSeedSchema | null,
  fallbackMessage: string
): SubmissionRejection {
  const message = body?.detail || body?.title || fallbackMessage
  const { fieldErrors, unmatched } = splitServerErrors(body?.errors, schema)
  if (unmatched.length > 0) return { message, fieldErrors, banner: unmatched.join(' ') }
  return { message, fieldErrors, banner: Object.keys(fieldErrors).length > 0 ? null : message }
}
