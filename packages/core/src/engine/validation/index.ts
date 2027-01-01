// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { z } from 'zod'
import type { Seed } from '../types.js'
import type { IIdGenerator } from '../../common/id-generator.js'
import { isLocalizedBranch, toLocalizedPatch, type LocaleConfig } from '../localization/localization.js'
import { holdsMaskPlaceholder, isValueWithheld } from '../privacy/policies.js'
import { compileSeedSchema } from './cache.js'
import { isEffectivelyEmpty } from './emptiness.js'
import { isPlainObject } from './primitives.js'
import { isPartialCompositeWrite, withoutPrototype } from './schema-builders.js'
import { mintRowIds } from './repeater-rows.js'
import { withBranchDefaults } from './field-constraints.js'
import { MAX_VALIDATION_ISSUES } from './limits.js'

export { isEffectivelyEmpty }

// Re-export the public file-branch symbol so the barrel surface stays complete.
export { MAX_ASSET_LIST_ITEMS, resolveFileOptions } from './file-branch.js'
export { DEFAULT_MAX_REPEATER_ITEMS, MAX_RELATION_IDS, MAX_VALIDATION_ISSUES } from './limits.js'

export { ambiguousRowIssues, mergedCompositeIssues } from './merged-composites.js'

export { clearedRequiredColumnIssues } from './cleared-columns.js'

export { publishRequirementIssues, type PublishCandidate } from './publish-requirements.js'

export {
  PATTERN_MAX_SOURCE_LENGTH,
  PATTERN_DEFAULT_MAX_LENGTH,
  UNIQUE_BRANCH_TYPES,
  DEFAULT_BRANCH_TYPES,
  compileTextPattern,
  withBranchDefaults,
} from './field-constraints.js'

// Re-export the composite-branch vocabulary so dashboard and API share one definition.
export {
  COMPOSITE_BRANCH_TYPES,
  SUBFIELD_DISALLOWED_TYPES,
  isCompositeBranch,
  isGroupValueEmpty,
} from './composite-branch.js'

/**
 * @module Engine/Validation
 *
 * Provides schema-driven validation and sanitization utilities for seed payloads
 * within BeechCMS. This module handles type checks, required fields, text limits,
 * rich text sanitization, relational key checks, and format constraints using Zod schemas.
 */

/**
 * Represents a single validation error detail returned when a seed payload field fails validation.
 */
export interface ValidationDetail {
  /** The name of the alias or field that failed validation. */
  field: string
  /** The expected type, format, or constraint (e.g., `'string'`, `'number(min:1)'`, `'required-field'`). */
  expected: string
  /** The type or status of the value actually received (e.g., `'null'`, `'array'`, `'missing'`). */
  received: string
  /** A human-readable error message explaining why validation failed. */
  message: string
}

/**
 * Options to configure the validation and sanitization behavior of the seed payload.
 */
export interface ValidateSeedPayloadOptions {
  /**
   * Whether to allow fields to be explicitly `null`.
   * @default false
   */
  allowNull?: boolean
  /**
   * The type of operation being validated, which determines whether `requiredOnCreate`
   * or `requiredOnUpdate` branch constraints are applied.
   * @default 'create'
   */
  operation?: 'create' | 'update'
  /**
   * If true, validation will fail if the resulting data payload contains no valid fields.
   * @default true
   */
  requireAtLeastOneValidField?: boolean
  /**
   * Whether to enforce validation of required fields (`requiredOnCreate` or `requiredOnUpdate`).
   * @default true
   */
  enforceRequiredFields?: boolean
  /**
   * The maximum allowed length (in characters/bytes) for text and rich text fields.
   * @default 50000
   */
  maxTextLength?: number
  /**
   * Required when the seed has branches of type `'relation'`.
   * Must be the same `IIdGenerator` instance used for id generation so that
   * swapping implementations (e.g. ULIDs) automatically updates validation.
   * Do NOT pass a concrete class — inject via the middleware / factory.
   */
  idGenerator?: IIdGenerator
  /**
   * Project language configuration. When provided, branches with `localized: true` accept a plain
   * value (stored under `defaultLocale`) or a locale dictionary, and validate to a `LocalizedPatch`.
   * When omitted, localized branches validate exactly like their base type — the pre-localization
   * contract. `requiredOnCreate` / `requiredOnUpdate` then check the default locale only.
   */
  localeConfig?: LocaleConfig
  /**
   * Fills absent fields with their `Branch.default`. Set it only where an entry is being created:
   * checking a partial set of values must not invent the others.
   * @default false
   */
  applyDefaults?: boolean
}

/**
 * The structured result returned by the seed payload validation process.
 */
export interface ValidateSeedPayloadResult {
  /**
   * The successfully validated and sanitized fields.
   * Only contains valid fields that matched the seed branches.
   */
  data: Record<string, unknown>
  /** Validation errors and unrecognized fields, at most {@link MAX_VALIDATION_ISSUES}. */
  details: ValidationDetail[]
  /** Field aliases present in the payload but not defined in the seed, at most {@link MAX_VALIDATION_ISSUES}. */
  unknownAliases: string[]
  /** List of fields containing potentially dangerous rich text content (e.g. XSS vectors). */
  dangerousFields: string[]
  /** List of required fields that were missing or effectively empty. */
  requiredFieldsMissing: string[]
  /** Flag indicating if the validated data payload contains at least one valid field. */
  hasAnyValidField: boolean
}

/**
 * Internal representation of fully resolved validation options with default values applied.
 */
export type ResolvedOptions = {
  allowNull: boolean
  operation: 'create' | 'update'
  requireAtLeastOneValidField: boolean
  enforceRequiredFields: boolean
  maxTextLength: number
  idGenerator: IIdGenerator | undefined
  localeConfig: LocaleConfig | undefined
}

/** Default maximum character length allowed for text and rich text branches. */
const DEFAULT_MAX_TEXT_LENGTH = 50_000

/** Set of valid content status values. */
const STATUS_VALUES = ['draft', 'review', 'published'] as const
/** Zod schema for content status enum validation. */
const statusSchema = z.enum(STATUS_VALUES)

/**
 * Detects missing or empty required fields based on whether the operation is create or update.
 *
 * @param seed - The seed definition.
 * @param rawPayload - Raw inputs provided to validation.
 * @param filtered - Payload with unknown aliases stripped.
 * @param parsedData - Parsed and validated data fields.
 * @param parseSucceeded - Whether Zod parsing succeeded.
 * @param options - The resolved validation options.
 * @returns An object containing lists of missing fields and structured validation details.
 */
function detectMissingRequired(
  seed: Seed,
  rawPayload: Record<string, unknown>,
  filtered: Record<string, unknown>,
  parsedData: Record<string, unknown>,
  parseSucceeded: boolean,
  options: ResolvedOptions,
): { missing: string[]; details: ValidationDetail[] } {
  const missing: string[] = []
  const details: ValidationDetail[] = []
  const op = options.operation

  for (const branch of seed.branches) {
    const isRequired = op === 'create' ? branch.requiredOnCreate : branch.requiredOnUpdate
    if (!isRequired) continue

    const isLocalizedUpdate = op === 'update' && options.localeConfig != null && isLocalizedBranch(branch)

    if (!Object.hasOwn(rawPayload, branch.alias)) {
      // Localized branches use patch semantics on update: the dashboard omits the branch entirely
      // when no locale was touched (see buildLocalizedPatch), which is equivalent to a patch that
      // does not name the default locale — leave it as stored rather than flagging it missing.
      if (isLocalizedUpdate) continue
      // A value the read withheld cannot be sent back: leaving it out keeps the stored one.
      if (op === 'update' && isValueWithheld(branch)) continue
      missing.push(branch.alias)
      details.push({
        field: branch.alias,
        expected: 'required-field',
        received: 'missing',
        message: `Field '${branch.alias}' is required for ${op}`,
      })
      continue
    }

    const value = parseSucceeded ? parsedData[branch.alias] : filtered[branch.alias]
    let candidate = value
    if (options.localeConfig && isLocalizedBranch(branch)) {
      // A localized branch is present when its default locale is; other locales are optional (brief §4).
      const { defaultLocale } = options.localeConfig
      const patch = toLocalizedPatch(value, options.localeConfig)
      // An update that does not name the default locale leaves it as stored — the write path merges
      // (applyLocalizedPatch) — so saving one translation cannot trip requiredOnUpdate.
      if (op === 'update' && !Object.hasOwn(patch, defaultLocale)) continue
      candidate = patch[defaultLocale]
    }
    // `{}` or a single cleared language may still be complete once merged: mergedCompositeIssues judges it.
    if (branch.type === 'group' && isPlainObject(candidate) && isPartialCompositeWrite(branch, options)) continue
    if (isEffectivelyEmpty(candidate, branch.type)) {
      missing.push(branch.alias)
      details.push({
        field: branch.alias,
        expected: 'required-field',
        received: 'empty',
        message: `Field '${branch.alias}' cannot be empty for ${op}`,
      })
    }
  }
  return { missing, details }
}

/**
 * Returns a string representing the runtime type of a value for error reporting.
 *
 * @param value - The value to describe.
 * @returns A string description of the value type (e.g. 'null', 'array', 'string').
 */
function describeReceivedType(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

/**
 * Builds a dotted/bracketed field path from a Zod issue path (e.g. 'items[0].name').
 *
 * @param path - Zod issue path segments.
 * @returns The full field path as a string, or 'payload' if the path is empty.
 */
function buildFieldPath(path: (string | number)[]): string {
  if (path.length === 0) return 'payload'
  return path.reduce<string>((result, segment, index) => {
    if (index === 0) return String(segment)
    return typeof segment === 'number' ? `${result}[${segment}]` : `${result}.${String(segment)}`
  }, '')
}

/**
 * Navigates a payload object by a Zod issue path to find the actual value that failed validation.
 *
 * @param filtered - Payload with unknown aliases stripped.
 * @param path - Zod issue path segments.
 * @returns The value found at the path, or undefined if unreachable.
 */
function resolveByPath(filtered: Record<string, unknown>, path: (string | number)[]): unknown {
  let current: unknown = filtered
  for (const segment of path) {
    if (current === null || current === undefined) return current
    if (typeof segment === 'number') {
      if (!Array.isArray(current)) return undefined
      current = current[segment]
    } else {
      if (typeof current !== 'object') return undefined
      current = Object.hasOwn(current, segment) ? (current as Record<string, unknown>)[segment] : undefined
    }
  }
  return current
}

/**
 * Formats expected error messages based on validation failure details.
 *
 * Zod v4 native `invalid_type` issues carry the expected type on `issue.expected`
 * directly. Custom `.refine`/`ctx.addIssue` checks in this codebase still encode
 * it as an `"Expected <type>"` message prefix, so that convention is kept as a fallback.
 *
 * @param issue - The Zod issue to derive the expected type from.
 * @returns The expected type format string.
 */
function expectedFromIssue(issue: z.ZodIssue): string {
  if (issue.code === 'invalid_type') return issue.expected
  const message = issue.message
  if (typeof message !== 'string' || message.trim() === '') return 'valid-field-value'
  return message.startsWith('Expected ') ? message.slice('Expected '.length) : message
}

/**
 * Separates known fields (present in seed definition) from unknown fields in a raw payload.
 *
 * @param seed - The seed definition.
 * @param payload - The raw payload.
 * @returns An object with filtered payload, array of unknown keys, and detail issues.
 */
function splitUnknownAliases(
  seed: Seed,
  payload: Record<string, unknown>,
): { filtered: Record<string, unknown>; unknown: string[]; details: ValidationDetail[] } {
  const knownAliases = new Set(seed.branches.map((branch) => branch.alias))
  const filtered: Record<string, unknown> = {}
  const unknown: string[] = []
  const details: ValidationDetail[] = []

  for (const alias of Object.keys(payload)) {
    if (knownAliases.has(alias)) {
      filtered[alias] = payload[alias]
      continue
    }
    if (unknown.length >= MAX_VALIDATION_ISSUES) continue
    unknown.push(alias)
    details.push({
      field: alias,
      expected: 'known-seed-alias',
      received: 'unknown-alias',
      message: `Field '${alias}' is not defined in seed '${seed.slug}'`,
    })
  }

  return { filtered, unknown, details }
}

/**
 * Recursively flattens Zod union validation issues to report underlying errors.
 *
 * @param issues - Raw Zod issues.
 * @param parentPath - Path context for nested structures.
 * @returns Flattened array of Zod issues.
 */
function flattenZodIssues(
  issues: z.ZodIssue[],
  parentPath: (string | number)[] = [],
  // One shared list: spreading a long list into `push` overflows the call stack.
  result: z.ZodIssue[] = [],
): z.ZodIssue[] {
  for (const issue of issues) {
    const issuePath = issue.path as (string | number)[]
    const currentPath = [...parentPath, ...issuePath]
    if (issue.code === 'invalid_union' && 'errors' in issue) {
      const unionErrors = (issue as { errors: z.ZodIssue[][] }).errors
      for (const subIssues of unionErrors) {
        flattenZodIssues(subIssues, currentPath, result)
      }
    } else {
      result.push({
        ...issue,
        path: currentPath,
      })
    }
  }
  return result
}

/**
 * Map Zod issues into structured ValidationDetail objects, identifying dangerous or unknown fields.
 *
 * @param seed - The seed definition.
 * @param issues - Raw Zod issues.
 * @param filtered - Payload with unknown aliases stripped.
 * @param options - The resolved validation options.
 * @returns Structured details, unknown lists, and dangerous lists.
 */
function processZodIssues(
  seed: Seed,
  issues: z.ZodIssue[],
  filtered: Record<string, unknown>,
  options: ResolvedOptions,
): { details: ValidationDetail[]; unknown: string[]; dangerous: string[] } {
  const details: ValidationDetail[] = []
  const unknown: string[] = []
  const dangerous: string[] = []

  const flatIssues = flattenZodIssues(issues)

  for (const issue of flatIssues) {
    if (issue.code === 'unrecognized_keys') {
      for (const alias of issue.keys.slice(0, MAX_VALIDATION_ISSUES)) {
        unknown.push(alias)
        details.push({
          field: alias,
          expected: 'known-seed-alias',
          received: 'unknown-alias',
          message: `Field '${alias}' is not defined in seed '${seed.slug}'`,
        })
      }
      continue
    }

    const issuePath = issue.path as (string | number)[]
    const valByPath = resolveByPath(filtered, issuePath)

    // Skip dummy invalid_type (expected: null) issues produced by Zod union when input is not null
    if (
      issue.code === 'invalid_type' &&
      (issue as { expected?: string }).expected === 'null' &&
      valByPath !== null
    ) {
      continue
    }

    // detectMissingRequired() already reports top-level required-and-missing branches;
    // skip redundant Zod issues when a required top-level field is omitted/undefined.
    if (
      options.enforceRequiredFields &&
      issuePath.length === 1 &&
      valByPath === undefined
    ) {
      continue
    }

    const field = buildFieldPath(issuePath)
    const params = (issue as { params?: Record<string, unknown> }).params
    if (params?.dangerous === true) {
      dangerous.push(field)
    }
    // Past the limit an issue is still read for `dangerous`, which decides how the write is refused.
    if (details.length >= MAX_VALIDATION_ISSUES) continue

    const expected = expectedFromIssue(issue)
    const received = describeReceivedType(resolveByPath(filtered, issuePath))

    let message = `Field '${field}' expects type '${expected}' but received '${received}'`
    if (received === 'string' && typeof issue.message === 'string' && issue.message.startsWith('Expected ')) {
      if (expected.includes('url') || expected.includes('string') || expected.includes('date') || expected.includes('file')) {
        message = `Field '${field}' has invalid format. Expected '${expected}' but received a non-matching string.`
      }
    }

    details.push({
      field,
      expected,
      received,
      message,
    })
  }

  return { details, unknown, dangerous }
}

/** Gives every row of every repeater present in `data` an `_id`. */
function mintRepeaterRowIds(seed: Seed, data: Record<string, unknown>, idGenerator: IIdGenerator): void {
  for (const branch of seed.branches) {
    const rows = data[branch.alias]
    if (branch.type === 'repeater' && Array.isArray(rows)) data[branch.alias] = mintRowIds(rows, idGenerator)
  }
}

/** The `masked` fields of `sent` that echo the placeholder a read answered with. */
function maskPlaceholderIssues(seed: Seed, sent: Record<string, unknown>): ValidationDetail[] {
  return seed.branches
    .filter((branch) => branch.policies?.visibility === 'masked' && Object.hasOwn(sent, branch.alias))
    .filter((branch) => holdsMaskPlaceholder(sent[branch.alias]))
    .map((branch) => ({
      field: branch.alias,
      expected: 'new-value',
      received: 'mask-placeholder',
      message: `Field '${branch.alias}' is masked: send a new value, or leave the field out to keep the stored one`,
    }))
}

/**
 * Validates and sanitizes a seed payload against its schema definition.
 *
 * This is the public entry point for seed payload validation. It strips unknown
 * aliases, coerces types, checks required fields on create/update, checks limits,
 * and performs rich text XSS checks without throwing exceptions.
 *
 * @param seed - The seed definition containing field/branch definitions.
 * @param payload - The raw payload values to validate and sanitize.
 * @param options - Validation settings to override defaults.
 * @returns A structured validation result containing parsed data, details of any issues, and flags.
 */
export function validateAndSanitizeSeedPayload(
  seed: Seed,
  payload: Record<string, unknown>,
  options: ValidateSeedPayloadOptions = {},
): ValidateSeedPayloadResult {
  const resolved: ResolvedOptions = {
    allowNull: options.allowNull ?? false,
    operation: options.operation ?? 'create',
    requireAtLeastOneValidField: options.requireAtLeastOneValidField ?? true,
    enforceRequiredFields: options.enforceRequiredFields ?? true,
    maxTextLength: options.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH,
    idGenerator: options.idGenerator,
    localeConfig: options.localeConfig,
  }

  const sent = splitUnknownAliases(seed, payload)
  const { unknown: preUnknown, details: preDetails } = sent
  const input = options.applyDefaults ? withBranchDefaults(seed.branches, payload) : payload
  const filtered = options.applyDefaults ? withBranchDefaults(seed.branches, sent.filtered) : sent.filtered

  const schema = compileSeedSchema(seed, resolved)
  const parsed = schema.safeParse(withoutPrototype(filtered))

  const accumulatedDetails: ValidationDetail[] = [...preDetails]
  const unknownAliases = new Set<string>(preUnknown)
  const dangerousFields = new Set<string>()
  let data: Record<string, unknown> = {}

  if (parsed.success) {
    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined) {
        data[key] = value
      }
    }
    // Minted after the parse: compiled schemas are cached and shared between id generators.
    if (resolved.idGenerator) mintRepeaterRowIds(seed, data, resolved.idGenerator)
  } else {
    const zodOutcome = processZodIssues(seed, parsed.error.issues, filtered, resolved)
    accumulatedDetails.push(...zodOutcome.details)
    for (const alias of zodOutcome.unknown) unknownAliases.add(alias)
    for (const field of zodOutcome.dangerous) dangerousFields.add(field)
  }

  let requiredFieldsMissing: string[] = []
  if (resolved.enforceRequiredFields) {
    const requiredOutcome = detectMissingRequired(seed, input, filtered, data, parsed.success, resolved)
    requiredFieldsMissing = requiredOutcome.missing
    accumulatedDetails.push(...requiredOutcome.details)
  }

  // Defaults do not count: a create has to carry something the caller sent.
  const hasSentField = Object.keys(data).some((alias) => Object.hasOwn(sent.filtered, alias))
  if (resolved.requireAtLeastOneValidField && !hasSentField) {
    accumulatedDetails.push({
      field: 'data',
      expected: 'at-least-one-valid-field',
      received: 'empty',
      message: 'Payload contains no valid fields after validation; check field types and values',
    })
  }

  for (const issue of maskPlaceholderIssues(seed, sent.filtered)) {
    delete data[issue.field]
    accumulatedDetails.push(issue)
  }

  return {
    data,
    details: accumulatedDetails.slice(0, MAX_VALIDATION_ISSUES),
    unknownAliases: [...unknownAliases].slice(0, MAX_VALIDATION_ISSUES),
    dangerousFields: [...dangerousFields].slice(0, MAX_VALIDATION_ISSUES),
    requiredFieldsMissing,
    hasAnyValidField: Object.keys(data).length > 0,
  }
}

/**
 * Type-guard validating if a value is a valid content status ('draft', 'review', or 'published').
 *
 * @param value - The value to check.
 * @returns True if the value is a valid content status, false otherwise.
 */
export function isValidContentStatus(value: unknown): value is (typeof STATUS_VALUES)[number] {
  return statusSchema.safeParse(value).success
}
