// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { z } from 'zod'
import type { Branch, Seed } from '../engine/types.js'
import type { IIdGenerator } from '../common/id-generator.js'
import { validateAndSanitizeSeedPayload, type ValidationDetail } from '../engine/validation/index.js'
import { resolveClassification } from '../engine/privacy/policies.js'
import type { IPrivacyService } from '../engine/privacy/privacy.service.js'
import { isLocaleDictionary, isLocalizedBranch, type LocaleConfig } from '../engine/localization/localization.js'
import { hasLocalizedSubFields } from '../engine/localization/localized-fields.js'
import { isGroupValueEmpty } from '../engine/validation/composite-branch.js'
import { isPlainObject } from '../engine/validation/primitives.js'

export const ENTRY_TEMPLATE_NAME_MAX_LENGTH = 80
export const MAX_ENTRY_TEMPLATES_PER_SEED = 20

const STORED_KEY_RE = /^br_[A-Za-z0-9]+$/

/** Trimmed; 1..80 characters after trim. */
export const entryTemplateNameSchema: z.ZodType<string> = z.string().trim().min(1).max(ENTRY_TEMPLATE_NAME_MAX_LENGTH)
/** Alias-keyed values, exactly the shape of an entry write body without slug/status. */
export const entryTemplateValuesSchema: z.ZodType<Record<string, unknown>> = z.record(z.string(), z.unknown())

export const createEntryTemplateInputSchema = z.object({
  name: entryTemplateNameSchema,
  values: entryTemplateValuesSchema.default({}),
})

export const updateEntryTemplateInputSchema = z
  .object({
    name: entryTemplateNameSchema.optional(),
    values: entryTemplateValuesSchema.optional(),
  })
  .refine((input) => input.name !== undefined || input.values !== undefined, {
    message: 'Provide at least one of name, values',
  })

export type CreateEntryTemplateInput = z.output<typeof createEntryTemplateInputSchema>
export type UpdateEntryTemplateInput = z.output<typeof updateEntryTemplateInputSchema>

/** One persisted value: plain, or sealed with IPrivacyService.encrypt(JSON.stringify(value)). */
export type StoredEntryTemplateValue = { readonly v: unknown } | { readonly enc: string }
/** Keyed by Branch ID (br_XX), never by alias. */
export type StoredEntryTemplateValues = Readonly<Record<string, StoredEntryTemplateValue>>

export interface EntryTemplateRecord {
  id: string
  seedSlug: string
  name: string
  values: StoredEntryTemplateValues
  createdAt: number   // unix seconds
  updatedAt: number
  updatedBy: string   // users.id of the last writer
}

/** The list shape: no values. */
export interface EntryTemplateSummary {
  id: string
  seedSlug: string
  name: string
  createdAt: number
  updatedAt: number
  updatedBy: string
}

/** The authoring shape: alias-keyed values for the caller, plus aliases withheld from them. */
export interface EntryTemplate extends EntryTemplateSummary {
  values: Record<string, unknown>
  concealed: string[]
}

export type EntryTemplateFieldIssueCode = 'unknown-field' | 'restricted-field'
export interface EntryTemplateFieldIssue {
  alias: string
  code: EntryTemplateFieldIssueCode
}

export interface OpenEntryTemplateOptions {
  /** content:read AND content:create on the seed (brief rule 7). */
  canReadConfidential: boolean
  /** From loadLocaleConfig; undefined when the seed has no localized branch. */
  localeConfig: LocaleConfig | undefined
}

export interface OpenedEntryTemplateValues {
  values: Record<string, unknown>
  concealed: string[]
}

function findBranchByAlias(seed: Seed, alias: string): Branch | undefined {
  return seed.branches.find((branch) => branch.alias === alias)
}

/**
 * Reports every alias of `values` that a template may not carry: aliases the seed lacks (this includes
 * envelope columns such as `slug` and `status`) and restricted (hashed) fields. Empty means OK.
 */
export function checkEntryTemplateFields(seed: Seed, values: Record<string, unknown>): EntryTemplateFieldIssue[] {
  const issues: EntryTemplateFieldIssue[] = []
  for (const alias of Object.keys(values)) {
    const branch = findBranchByAlias(seed, alias)
    if (!branch) issues.push({ alias, code: 'unknown-field' })
    else if (resolveClassification(branch).storage === 'hash') issues.push({ alias, code: 'restricted-field' })
  }
  return issues
}

export function isConfidentialBranch(branch: Branch): boolean {
  return resolveClassification(branch).storage === 'encrypt'
}

/**
 * Binds sanitized alias-keyed values to Branch IDs and seals the confidential ones.
 * @throws Error when an alias is unknown or restricted (callers run {@link checkEntryTemplateFields} first).
 */
export async function sealEntryTemplateValues(
  seed: Seed,
  sanitized: Record<string, unknown>,
  privacy: IPrivacyService,
): Promise<StoredEntryTemplateValues> {
  const stored: Record<string, StoredEntryTemplateValue> = {}
  for (const [alias, value] of Object.entries(sanitized)) {
    if (value === undefined) continue
    const branch = findBranchByAlias(seed, alias)
    if (!branch || resolveClassification(branch).storage === 'hash') {
      throw new Error(`Entry template cannot store field '${alias}'`)
    }
    stored[branch.id] = isConfidentialBranch(branch)
      ? { enc: await privacy.encrypt(JSON.stringify(value)) }
      : { v: value }
  }
  return stored
}

/** Keeps only registered locales; an emptied dictionary yields `undefined`. */
function pruneLocaleDictionary(value: unknown, localeConfig: LocaleConfig | undefined): unknown {
  if (!localeConfig || !isLocaleDictionary(value)) return value
  const kept = Object.fromEntries(Object.entries(value).filter(([locale]) => localeConfig.locales.includes(locale)))
  return Object.keys(kept).length > 0 ? kept : undefined
}

/**
 * {@link pruneLocaleDictionary} on every localized sub-field of a group or of each repeater row. A group left
 * empty yields `undefined`; rows are kept.
 */
function pruneCompositeValue(branch: Branch, value: unknown, localeConfig: LocaleConfig | undefined): unknown {
  if (!localeConfig || !hasLocalizedSubFields(branch)) return value

  const fields = branch.fields ?? []
  const pruneObject = (item: unknown): unknown => {
    if (!isPlainObject(item)) return item
    const pruned = { ...item }
    for (const sub of fields) {
      if (!isLocalizedBranch(sub) || !Object.hasOwn(pruned, sub.alias)) continue
      const kept = pruneLocaleDictionary(pruned[sub.alias], localeConfig)
      if (kept === undefined) delete pruned[sub.alias]
      else pruned[sub.alias] = kept
    }
    return pruned
  }

  if (branch.type === 'repeater') return Array.isArray(value) ? value.map(pruneObject) : value
  const group = pruneObject(value)
  return isGroupValueEmpty(group, fields) ? undefined : group
}

/**
 * Turns a stored blob back into alias-keyed values in seed branch order. Never throws: values of deleted or
 * restricted fields, undecryptable values and unregistered locales are dropped; confidential values the caller
 * may not read are listed in `concealed` instead.
 */
export async function openEntryTemplateValues(
  seed: Seed,
  stored: StoredEntryTemplateValues,
  privacy: IPrivacyService,
  options: OpenEntryTemplateOptions,
): Promise<OpenedEntryTemplateValues> {
  const values: Record<string, unknown> = {}
  const concealed: string[] = []

  for (const branch of seed.branches) {
    const entry = stored[branch.id]
    if (!entry || resolveClassification(branch).storage === 'hash') continue

    const isSealed = 'enc' in entry
    if ((isSealed || isConfidentialBranch(branch)) && !options.canReadConfidential) {
      concealed.push(branch.alias)
      continue
    }

    let value: unknown
    if (isSealed) {
      try {
        value = JSON.parse(await privacy.decrypt(entry.enc))
      } catch {
        continue
      }
    } else {
      value = entry.v
    }

    value = isLocalizedBranch(branch)
      ? pruneLocaleDictionary(value, options.localeConfig)
      : pruneCompositeValue(branch, value, options.localeConfig)
    if (value !== undefined) values[branch.alias] = value
  }

  return { values, concealed }
}

/** Values of a template checked against the seed's current field types. */
export interface EntryTemplateUseCheck {
  /** Alias-keyed values that still fit their field, unchanged (the opened shape, not the sanitized output). */
  values: Record<string, unknown>
  /** The engine's validation details for every value left out; `field` is the engine's path (`count`, `summary.en`). */
  issues: ValidationDetail[]
}

/** The answer of `GET /api/content/:slug/entry-templates/:templateId/prefill`. */
export interface EntryTemplatePrefill {
  values: Record<string, unknown>
  issues: ValidationDetail[]
  /** The template stored at least one value and none survived (deleted fields, incompatible values). */
  allValuesDiscarded: boolean
}

export interface CheckEntryTemplateValuesForUseOptions {
  idGenerator: IIdGenerator | undefined
  localeConfig: LocaleConfig | undefined
}

/**
 * Checks opened template values against the seed's current fields, one alias at a time: a failed parse
 * empties the engine's `data` for the whole payload, so one bad value must not hide the others.
 * The options are those used when a template is saved, so "fits" means the same at use as at save.
 * Never throws; does not decrypt, resolve or filter permissions.
 */
export function checkEntryTemplateValuesForUse(
  seed: Seed,
  values: Record<string, unknown>,
  options: CheckEntryTemplateValuesForUseOptions,
): EntryTemplateUseCheck {
  const fitting: Record<string, unknown> = {}
  const issues: ValidationDetail[] = []

  for (const [alias, value] of Object.entries(values)) {
    const validation = validateAndSanitizeSeedPayload(seed, { [alias]: value }, {
      operation: 'update',
      allowNull: false,
      requireAtLeastOneValidField: false,
      enforceRequiredFields: false,
      idGenerator: options.idGenerator,
      localeConfig: options.localeConfig,
    })
    if (validation.details.length === 0) fitting[alias] = value
    else issues.push(...validation.details)
  }

  return { values: fitting, issues }
}

/** Tolerant parse of the persisted column: anything that is not a well-formed `br_` entry is dropped. */
export function parseStoredEntryTemplateValues(raw: unknown): StoredEntryTemplateValues {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const stored: Record<string, StoredEntryTemplateValue> = {}
  for (const [key, entry] of Object.entries(raw)) {
    if (!STORED_KEY_RE.test(key) || typeof entry !== 'object' || entry === null) continue
    if (Object.hasOwn(entry, 'v')) stored[key] = { v: (entry as { v: unknown }).v }
    else if (typeof (entry as { enc?: unknown }).enc === 'string') stored[key] = { enc: (entry as { enc: string }).enc }
  }
  return stored
}

export function toEntryTemplateSummary(record: EntryTemplateRecord): EntryTemplateSummary {
  const { id, seedSlug, name, createdAt, updatedAt, updatedBy } = record
  return { id, seedSlug, name, createdAt, updatedAt, updatedBy }
}
