// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { FormBranchSchema, FormBranchType, FormDataClassification, FormSeedSchema } from '../types.js'
import { publicSeedUrl } from './public-url.js'

/** The body of `GET /api/v1/public/:seed/schema`, before any of it is trusted. */
interface PublicSchemaResponse {
  slug: string
  label?: string
  branches?: Array<Record<string, unknown>>
}

const CLASSIFICATIONS: readonly string[] = ['public', 'internal', 'restricted', 'confidential']

/** Branch types a form renders with the control of the same name. */
const SAME_NAME_TYPES: readonly string[] = ['file', 'number', 'boolean', 'date']

/** Reads the canonical tier the public schema reports under `policies.classification`. */
function toClassification(policies: unknown): FormDataClassification | undefined {
  const raw = (policies as { classification?: unknown } | null | undefined)?.classification
  return typeof raw === 'string' && CLASSIFICATIONS.includes(raw) ? (raw as FormDataClassification) : undefined
}

function toOptions(options: unknown): FormBranchSchema['options'] {
  if (!Array.isArray(options)) return undefined
  return (options as Array<{ label: string; value: string | number } | string>).map((option) =>
    typeof option === 'string' ? { label: option, value: option } : option
  )
}

/** The control a branch is rendered with. Some are recognized by alias: the schema types them as plain text. */
function toFormType(type: string, alias: string, hasOptions: boolean): FormBranchType {
  if (type === 'email' || alias === 'email') return 'email'
  if (SAME_NAME_TYPES.includes(type)) return type as FormBranchType
  if (hasOptions) return 'select'
  const isLongText = type === 'richtext' || (type === 'text' && (alias === 'message' || alias === 'description'))
  return isLongText ? 'text' : 'string'
}

const optionalString = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

function toFormBranch(branch: Record<string, unknown>): FormBranchSchema {
  const alias = String(branch.alias || '')
  const type = String(branch.type || '')
  const options = toOptions(branch.options)
  return {
    alias,
    type: toFormType(type, alias, options !== undefined && options.length > 0),
    label: optionalString(branch.label) ?? alias,
    classification: toClassification(branch.policies),
    required: Boolean(branch.requiredOnCreate ?? branch.required),
    placeholder: optionalString(branch.placeholder),
    options,
    arrayValue: type === 'tags',
    defaultValue: branch.default,
    helpText: optionalString(branch.helpText),
    accept: optionalString(branch.accept),
  }
}

/**
 * Loads a seed's public schema as the form renders it.
 *
 * @param fields Aliases to keep (all of them when `included` is empty) and aliases to leave out.
 * @returns `null` when the answer carries no branch list.
 * @throws when the request fails or the server answers with an error status.
 */
export async function fetchFormSchema(
  source: { baseUrl: string; apiKey: string; seedSlug: string },
  fields: { included: string[]; excluded: string[] }
): Promise<FormSeedSchema | null> {
  const headers: Record<string, string> = {}
  if (source.apiKey) headers['X-API-Key'] = source.apiKey

  const res = await fetch(publicSeedUrl(source.baseUrl, source.seedSlug, 'schema'), { headers })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const found = (await res.json()) as PublicSchemaResponse | null
  if (!found || !Array.isArray(found.branches)) return null

  const isShown = (alias: string) =>
    (fields.included.length === 0 || fields.included.includes(alias)) && !fields.excluded.includes(alias)

  return {
    slug: found.slug,
    label: found.label,
    branches: found.branches.filter((branch) => isShown(String(branch.alias || ''))).map(toFormBranch),
  }
}

const schemaCacheKey = (seedSlug: string) => `beech_schema_${seedSlug}`

/** The cached schema as stored, or `null` when there is none or the browser refuses storage access. */
export function readCachedSchemaText(seedSlug: string): string | null {
  try {
    if (typeof window === 'undefined') return null
    const key = schemaCacheKey(seedSlug)
    return window.sessionStorage?.getItem(key) || window.localStorage?.getItem(key) || null
  } catch {
    return null
  }
}

/** The cached schema, or `null` when there is none or it cannot be parsed. */
export function readCachedSchema(seedSlug: string): FormSeedSchema | null {
  const text = readCachedSchemaText(seedSlug)
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function cacheSchema(seedSlug: string, schema: FormSeedSchema): void {
  try {
    if (typeof window === 'undefined') return
    window.sessionStorage?.setItem(schemaCacheKey(seedSlug), JSON.stringify(schema))
  } catch {
    // Storage full or refused: the next mount loads the schema again.
  }
}
