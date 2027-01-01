// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { z } from 'zod'
import type { Branch } from '../types.js'
import type { IIdGenerator } from '../../common/id-generator.js'
import type { ResolvedOptions } from './index.js'
import { extensionFromUrl, isExtensionAccepted } from '../../media/file-types.js'
import {
  isLocalizedBranch,
  isLocalizedWriteDictionary,
  toLocalizedPatch,
  type LocaleConfig,
  type LocalizedPatch,
} from '../localization/localization.js'
import { hasLocalizedSubFields } from '../localization/localized-fields.js'
import { cleanString, stripControlChars, byteLength, isPlainObject, exceedsMaxDepth } from './primitives.js'
import { isEffectivelyEmpty } from './emptiness.js'
import { isSingleChoiceTags, tagOptionValues } from '../seeds/tag-options.js'
import { normalizeTagValue, TAG_MAX_COUNT, TAG_MAX_LENGTH, TAG_RAW_MAX_COUNT } from '../seeds/tag-value.js'
import { sanitizeRichtext, RICHTEXT_MAX_DEPTH } from './richtext-sanitizer.js'
import { textConstraintViolation } from './field-constraints.js'
import { hasOnlyUnknownKeys, isGroupValueEmpty, SUBFIELD_DISALLOWED_TYPES } from './composite-branch.js'
import { REPEATER_ROW_ID_KEY, REPEATER_ROW_ID_RE } from './repeater-rows.js'
import { DEFAULT_MAX_REPEATER_ITEMS, MAX_RELATION_IDS } from './limits.js'
import { resolveFileOptions, isAssetListBranch, collectAssetListItems, extractFileCandidate } from './file-branch.js'

/**
 * Validates if a string is a valid ISO 8601 date.
 *
 * @param value - The date string to validate.
 * @returns True if the string is a valid ISO date, false otherwise.
 */
function isValidIsoDate(value: string): boolean {
  // Hours end at 23 and offsets at +14:00: `Date.parse` takes `T24:00` and `+23:00`.
  if (!/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:0\d|1[0-4])(?::?[0-5]\d)?)?)?$/.test(value)) {
    return false
  }
  const ts = Date.parse(value)
  if (Number.isNaN(ts)) return false

  const y = Number.parseInt(value.slice(0, 4), 10)
  const m = Number.parseInt(value.slice(5, 7), 10)
  const d = Number.parseInt(value.slice(8, 10), 10)

  // `Date.UTC` reads a year below 100 as 19xx.
  const date = new Date(0)
  date.setUTCFullYear(y, m - 1, d)
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  )
}

/**
 * Wraps a Zod schema to allow null values if `allowNull` is enabled.
 *
 * @param schema - The base schema to wrap.
 * @param allowNull - Whether to allow null values.
 * @returns The wrapped union schema or the base schema.
 */
function withNullable<T extends z.ZodTypeAny>(schema: T, allowNull: boolean): z.ZodTypeAny {
  return allowNull ? z.union([schema, z.null()]) : schema
}

/**
 * Preprocesses input to convert empty strings or nulls to appropriate fallbacks.
 *
 * @param schema - The Zod schema to apply post-preprocessing.
 * @param allowNull - Whether null/empty should fall back to null (true) or undefined (false).
 * @returns The preprocessed Zod schema.
 */
function withEmptyPreprocessing<T extends z.ZodTypeAny>(schema: T, allowNull: boolean): z.ZodTypeAny {
  const fallback = allowNull ? null : undefined
  const wrapped: z.ZodTypeAny = allowNull ? schema.optional().nullable() : schema.optional()
  return z.preprocess(
    (val) => (val === '' ? fallback : val),
    wrapped,
  )
}

/**
 * Rejects a value longer than `max` as a whole, before any of its items is parsed, so the cost of a
 * rejected array and the number of its issues do not grow with its length.
 *
 * @param schema - The array schema to protect.
 * @param max - The longest array the schema receives.
 * @param expected - The constraint reported for a longer one.
 * @returns The guarded schema.
 */
function boundedArray(schema: z.ZodTypeAny, max: number, expected: string): z.ZodTypeAny {
  return z.preprocess((value, ctx) => {
    if (Array.isArray(value) && value.length > max) {
      ctx.addIssue({ code: 'custom', message: `Expected ${expected}` })
      return z.NEVER
    }
    return value
  }, schema)
}

/** As {@link cleanString}, but the indentation of the first line stays: in markdown it makes a code block. */
function cleanMarkdown(value: string): string {
  return stripControlChars(value).replace(/^\s*\n/, '').trimEnd()
}

/** Longest URL a file field stores. */
const FILE_URL_MAX_LENGTH = 8192

const fileUrlSchema = z.url().max(FILE_URL_MAX_LENGTH, { message: `Expected file(urlMax:${FILE_URL_MAX_LENGTH})` })

/**
 * Compiles a Zod validation schema for a text branch.
 *
 * @param options - The resolved validation options.
 * @param allowNull - Whether null values are allowed.
 * @returns The compiled text schema.
 */
function textSchema(branch: Branch, options: ResolvedOptions, allowNull: boolean): z.ZodTypeAny {
  const constraints = branch.textOptions
  const clean = branch.format === 'markdown' ? cleanMarkdown : cleanString
  const inner = z
    .string()
    .transform((value) => clean(value))
    .superRefine((value, ctx) => {
      // The global cap goes first: nothing longer may reach the pattern.
      const violation = byteLength(value) > options.maxTextLength
        ? `string(max:${options.maxTextLength})`
        : constraints && textConstraintViolation(value, constraints)
      if (violation) ctx.addIssue({ code: 'custom', message: `Expected ${violation}` })
    })
  return withNullable(inner, allowNull)
}

/**
 * Compiles a Zod validation schema for a rich text branch, including sanitization.
 *
 * @param options - The resolved validation options.
 * @param allowNull - Whether null values are allowed.
 * @returns The compiled rich text schema.
 */
function richtextSchema(options: ResolvedOptions, allowNull: boolean): z.ZodTypeAny {
  const inner = z.any().transform((value, ctx) => {
    // The limit bounds what was sent: the document built around a plain string does not count.
    const sanitized = sanitizeRichtext(value, options.maxTextLength)
    // One issue per value: a rejected one usually breaks several of these at once.
    if (sanitized.tooDeep) {
      // Still refused as dangerous: no editor produces such a document.
      ctx.addIssue({ code: 'custom', message: `Expected richtext(maxDepth:${RICHTEXT_MAX_DEPTH})`, params: { dangerous: true } })
    } else if (sanitized.oversize) {
      ctx.addIssue({ code: 'custom', message: `Expected richtext(max:${options.maxTextLength})` })
    } else if (sanitized.dangerous) {
      ctx.addIssue({ code: 'custom', message: 'Dangerous richtext content', params: { dangerous: true } })
    } else if (!sanitized.valid) {
      ctx.addIssue({ code: 'custom', message: 'Expected richtext-json|string' })
    }
    return sanitized.value
  })
  return withNullable(inner, allowNull)
}

/**
 * Compiles a Zod validation schema for a number branch with min/max/step checks.
 *
 * @param branch - The number branch definition.
 * @param allowNull - Whether null values are allowed.
 * @returns The compiled number schema.
 */
function numberSchema(branch: Branch, allowNull: boolean): z.ZodTypeAny {
  const opts = branch.numberOptions
  const base = z.number().superRefine((val, ctx) => {
    if (!Number.isFinite(val)) {
      ctx.addIssue({ code: 'custom', message: 'Expected finite number' })
      return
    }
    if (opts?.min !== undefined && val < opts.min) {
      ctx.addIssue({ code: 'custom', message: `Expected number(min:${opts.min})` })
      return
    }
    if (opts?.max !== undefined && val > opts.max) {
      ctx.addIssue({ code: 'custom', message: `Expected number(max:${opts.max})` })
      return
    }
    if (opts?.step !== undefined) {
      const step = opts.step
      const origin = opts.min ?? 0
      // Compared with the nearest multiple within a few units in the last place: `0.1 + 0.2` is on step 0.1.
      const nearest = origin + Math.round((val - origin) / step) * step
      const tolerance = 8 * Number.EPSILON * Math.max(Math.abs(val), Math.abs(origin), Math.abs(step))
      if (step !== 0 && Math.abs(val - nearest) > tolerance) {
        ctx.addIssue({ code: 'custom', message: `Expected number(step:${step})` })
      }
    }
  })
  return withEmptyPreprocessing(base, allowNull)
}

/**
 * Compiles a Zod validation schema for a boolean branch.
 *
 * @param allowNull - Whether null values are allowed.
 * @returns The compiled boolean schema.
 */
function booleanSchema(allowNull: boolean): z.ZodTypeAny {
  return withEmptyPreprocessing(z.boolean(), allowNull)
}

/**
 * Compiles a Zod validation schema for a date branch checking for valid ISO date format.
 *
 * @param allowNull - Whether null values are allowed.
 * @returns The compiled date schema.
 */
function dateSchema(allowNull: boolean): z.ZodTypeAny {
  const base = z
    .string()
    .transform((value) => cleanString(value as string))
    .refine((value) => isValidIsoDate(value), { message: 'Expected date(ISO)' })
  return withEmptyPreprocessing(base, allowNull)
}

/** Max nesting depth accepted when walking a `json` branch value. */
const JSON_MAX_DEPTH = 50

/** Whether any object in `value` has a `__proto__` key: copying one sets a prototype instead of storing it. */
function hasProtoKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasProtoKey)
  if (!isPlainObject(value)) return false
  return Object.hasOwn(value, '__proto__') || Object.values(value).some(hasProtoKey)
}

/** Strips control characters from the string leaves of a value whose depth was already checked. */
function sanitizeJsonValue(value: unknown): unknown {
  if (typeof value === 'string') return stripControlChars(value)
  if (Array.isArray(value)) return value.map(sanitizeJsonValue)
  if (!isPlainObject(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitizeJsonValue(item)]))
}

/**
 * Compiles a Zod validation schema for a `json` branch, bounding size and nesting
 * depth like richtext, and stripping control characters from string leaves.
 *
 * @param options - The resolved validation options.
 * @param allowNull - Whether null values are allowed.
 * @returns The compiled JSON schema.
 */
function jsonSchema(options: ResolvedOptions, allowNull: boolean): z.ZodTypeAny {
  // Not a union of object and array: every branch of a union reports its own error.
  const base = z
    .any()
    .transform((val: unknown, ctx) => {
      if (!Array.isArray(val) && !isPlainObject(val)) {
        ctx.addIssue({ code: 'custom', message: 'Expected json(object|array)' })
        return z.NEVER
      }
      // Fail-fast depth pre-check BEFORE any JSON.stringify: deep nesting stack-
      // overflows JSON.stringify (recursive) before the size check or the
      // depth-guarded sanitizing walk below ever run (#443).
      if (exceedsMaxDepth(val, JSON_MAX_DEPTH)) {
        ctx.addIssue({ code: 'custom', message: `Expected json(maxDepth:${JSON_MAX_DEPTH})` })
        return z.NEVER
      }
      // Fail-fast size check before the sanitizing walk, same order as richtext.
      const rawSize = byteLength(JSON.stringify(val))
      if (rawSize > options.maxTextLength) {
        ctx.addIssue({ code: 'custom', message: `Expected json(max:${options.maxTextLength})` })
        return z.NEVER
      }
      if (hasProtoKey(val)) {
        ctx.addIssue({ code: 'custom', message: 'Expected json(no __proto__ key)' })
        return z.NEVER
      }
      return sanitizeJsonValue(val)
    })
  return withEmptyPreprocessing(base, allowNull)
}

/**
 * Compiles a Zod validation schema for a `tags` branch: a small array of short labels.
 * Free values go through {@link normalizeTagValue} (invisible/control characters removed, whitespace
 * collapsed, NFC) and may not exceed {@link TAG_MAX_LENGTH} characters; at most {@link TAG_MAX_COUNT} survive.
 * With `options` the array is a closed vocabulary (exact, case-sensitive match after NFC, no trimming);
 * without, values are normalized and those that clean to nothing are dropped. Duplicates are rejected, never merged,
 * and a single-choice branch (`multiple: false`) accepts at most one value. The first violated
 * rule emits one issue for the whole array.
 *
 * @param branch - The tags branch definition.
 * @param allowNull - Whether null values are allowed.
 * @returns The compiled tags schema.
 */
function tagsSchema(branch: Branch, allowNull: boolean): z.ZodTypeAny {
  const allowedValues = tagOptionValues(branch)
  const isClosedVocabulary = allowedValues.length > 0
  const base = z
    .array(z.string())
    .transform((tags, ctx) => {
      const values: string[] = []
      for (const tag of tags) {
        if (isClosedVocabulary) {
          // Exact match: only NFC is applied, so a padded or invisible-char variant of an option is rejected.
          values.push(tag.normalize('NFC'))
          continue
        }
        const normalized = normalizeTagValue(tag)
        if (!normalized.ok) {
          const expected = normalized.reason === 'too-long' ? `tags(item-max:${TAG_MAX_LENGTH})` : 'tags(valid-text)'
          ctx.addIssue({ code: 'custom', message: `Expected ${expected}` })
          return z.NEVER
        }
        if (normalized.value.length > 0) values.push(normalized.value)
      }
      if (isClosedVocabulary && values.some((tag) => !allowedValues.includes(tag))) {
        ctx.addIssue({ code: 'custom', message: `Expected tags(one-of:${allowedValues.join('|')})` })
        return z.NEVER
      }
      if (values.length > TAG_MAX_COUNT) {
        ctx.addIssue({ code: 'custom', message: `Expected tags(max:${TAG_MAX_COUNT})` })
        return z.NEVER
      }
      if (new Set(values).size !== values.length) {
        ctx.addIssue({ code: 'custom', message: 'Expected tags(unique)' })
        return z.NEVER
      }
      if (isSingleChoiceTags(branch) && values.length > 1) {
        ctx.addIssue({ code: 'custom', message: 'Expected tags(max:1)' })
        return z.NEVER
      }
      return values
    })
  // Coarse guard so a huge payload is not scanned; the real cap applies after blanks are dropped.
  return withEmptyPreprocessing(boundedArray(base, TAG_RAW_MAX_COUNT, `tags(max:${TAG_MAX_COUNT})`), allowNull)
}

/**
 * Compiles a Zod validation schema for a relation branch, validating ID formats using an ID generator.
 *
 * @param branch - The relation branch definition.
 * @param options - The resolved validation options.
 * @returns The compiled relation schema.
 */
function relationSchema(branch: Branch, options: ResolvedOptions): z.ZodTypeAny {
  const gen = options.idGenerator
  if (!gen) {
    throw new Error(
      'IIdGenerator must be provided in ValidateSeedPayloadOptions when validating seeds with relation branches. ' +
      'Pass `idGenerator` (e.g. SystemIdGenerator) in the options object.',
    )
  }
  const idSchema = z.string().refine(
    (value) => gen.isValid(value),
    { message: 'Expected valid-relation-id' },
  )
  // Many-to-many: expect string[] with no duplicates
  if (branch.multiple === true) {
    const arraySchema = z.array(idSchema).refine(
      (arr) => new Set(arr).size === arr.length,
      { message: 'Expected unique-relation-ids' },
    )
    return withEmptyPreprocessing(
      boundedArray(arraySchema, MAX_RELATION_IDS, `array(max:${MAX_RELATION_IDS})`),
      options.allowNull,
    )
  }
  return withEmptyPreprocessing(idSchema, options.allowNull)
}

/**
 * Compiles a Zod validation schema for file or asset list branches.
 *
 * @param branch - The file branch definition.
 * @param allowNull - Whether null values are allowed.
 * @returns The compiled file schema.
 */
function fileSchema(branch: Branch, allowNull: boolean): z.ZodTypeAny {
  const { accept, maxSize } = resolveFileOptions(branch)
  const verifyExtension = (url: string, ctx: z.RefinementCtx): boolean => {
    if (accept === 'any') return true
    const ext = extensionFromUrl(url)
    if (isExtensionAccepted(ext, accept)) return true
    ctx.addIssue({ code: 'custom', message: `Expected valid-${accept}-url-with-extension` })
    return false
  }
  const verifySize = (size: number | null, ctx: z.RefinementCtx): boolean => {
    if (size === null || size <= maxSize) return true
    ctx.addIssue({ code: 'custom', message: `Expected file(maxSize:${maxSize})` })
    return false
  }

  if (isAssetListBranch(branch)) {
    const inner = z
      .any()
      .transform((raw, ctx) => {
        const items = collectAssetListItems(raw)
        if (items === null) {
          ctx.addIssue({ code: 'custom', message: 'Expected valid-url-string[]' })
          return z.NEVER
        }
        for (const item of items) {
          if (!verifyExtension(item.url, ctx)) return z.NEVER
          if (!verifySize(item.size, ctx)) return z.NEVER
        }
        return items.map((item) => item.url)
      })
      .pipe(z.array(fileUrlSchema))
    return withEmptyPreprocessing(inner, allowNull)
  }

  const inner = z
    .any()
    .transform((raw, ctx) => {
      const candidate = extractFileCandidate(raw)
      if (!candidate) {
        ctx.addIssue({ code: 'custom', message: 'Expected valid-url-string' })
        return z.NEVER
      }
      if (!verifyExtension(candidate.url, ctx)) return z.NEVER
      if (!verifySize(candidate.size, ctx)) return z.NEVER
      return candidate.url
    })
    .pipe(fileUrlSchema)
  return withEmptyPreprocessing(inner, allowNull)
}

/**
 * Compiles the object schema shared by a `repeater` item and a `group` value: one key per sub-field,
 * required sub-fields per `options.operation`, sub-fields of a disallowed type skipped. With a language
 * configuration, a localized sub-field validates like a localized branch and is required in the default locale.
 *
 * @param fields - The composite branch's declared sub-fields.
 * @param options - The resolved validation options.
 * @param identity - Extra keys the object accepts besides its sub-fields (a repeater row's `_id`).
 * @returns The compiled object schema.
 */
function compositeObjectSchema(
  fields: Branch[],
  options: ResolvedOptions,
  identity: Record<string, z.ZodTypeAny> = {},
): z.ZodTypeAny {
  const requiredFlag = options.operation === 'create' ? 'requiredOnCreate' : 'requiredOnUpdate'
  const subBranches = fields.filter((sub) => !SUBFIELD_DISALLOWED_TYPES.has(sub.type))

  const shape: Record<string, z.ZodTypeAny> = { ...identity }
  const requiredSubs: Branch[] = []
  for (const sub of subBranches) {
    const localeConfig = isLocalizedBranch(sub) ? options.localeConfig : undefined
    const subSchema = localeConfig ? localizedSchema(sub, options, localeConfig) : schemaForBranch(sub, options)
    const isRequired = options.enforceRequiredFields && sub[requiredFlag]
    // A required localized key stays optional: zod reports an absent transform as `nonoptional`, hiding the
    // `non-empty(required)` issue the refinement below raises.
    shape[sub.alias] = isRequired && !localeConfig ? subSchema : subSchema.optional()
    if (isRequired) requiredSubs.push(sub)
  }
  // z.object() strips unknown keys by default — old item shapes from a renamed/
  // removed sub-field are dropped rather than rejected (sprint 10 §5.1).
  // Making the key non-optional above only guards presence: leaf schemas fold ""
  // to `undefined` (withEmptyPreprocessing) or accept whitespace-only text, so a
  // required sub-field still needs the same value-level emptiness check top-level
  // required branches get from detectMissingRequired (issue #444).
  const object = z.object(shape).superRefine((item, ctx) => {
    for (const sub of requiredSubs) {
      let value: unknown = Object.hasOwn(item, sub.alias) ? item[sub.alias] : undefined
      if (options.localeConfig && isLocalizedBranch(sub) && isPlainObject(value)) {
        value = value[options.localeConfig.defaultLocale]
      }
      if (isEffectivelyEmpty(value, sub.type)) {
        ctx.addIssue({ code: 'custom', path: [sub.alias], message: 'Expected non-empty(required)' })
      }
    }
  })
  return z.preprocess(withoutPrototype, object)
}

/** A copy of an object with no prototype, so an absent `constructor` or `toString` field reads as absent. */
export function withoutPrototype(value: unknown): unknown {
  return isPlainObject(value) ? Object.assign(Object.create(null) as object, value) : value
}

/** A row's `_id`: optional, with `null` and `''` meaning "no identity yet". */
const repeaterRowIdSchema = z.preprocess(
  (val) => (val === null || val === '' ? undefined : val),
  z
    .string({ message: 'Expected valid-row-id' })
    .regex(REPEATER_ROW_ID_RE, { message: 'Expected valid-row-id' })
    .optional(),
)

/** Rejects a repeated `_id`: choosing which copy is the original would attach row data at random. */
function rejectDuplicateRowIds(rows: unknown[], ctx: z.RefinementCtx): void {
  const seen = new Set<unknown>()
  rows.forEach((row, index) => {
    const id = (row as Record<string, unknown>)[REPEATER_ROW_ID_KEY]
    if (id === undefined) return
    if (seen.has(id)) {
      ctx.addIssue({ code: 'custom', path: [index, REPEATER_ROW_ID_KEY], message: 'Expected unique-row-id' })
    }
    seen.add(id)
  })
}

/** True when a write to `branch` patches its stored value, so only the merged value tells whether it is complete. */
export function isPartialCompositeWrite(branch: Branch, options: ResolvedOptions): boolean {
  return (
    options.operation === 'update' &&
    options.allowNull &&
    options.localeConfig !== undefined &&
    hasLocalizedSubFields(branch)
  )
}

/** Options the sub-fields of `branch` compile with: a partial write leaves "required" to the merged value. */
function subFieldOptions(branch: Branch, options: ResolvedOptions): ResolvedOptions {
  return isPartialCompositeWrite(branch, options) ? { ...options, enforceRequiredFields: false } : options
}

/**
 * Compiles a Zod validation schema for repeater branches, validating arrays of items matching sub-fields.
 *
 * @param branch - The repeater branch definition.
 * @param options - The resolved validation options.
 * @returns The compiled repeater schema.
 */
function repeaterSchema(branch: Branch, options: ResolvedOptions): z.ZodTypeAny {
  const rowSchema = compositeObjectSchema(branch.fields ?? [], subFieldOptions(branch, options), {
    [REPEATER_ROW_ID_KEY]: repeaterRowIdSchema,
  })
  let arraySchema = z.array(rowSchema)
  if (Number.isInteger(branch.minItems) && (branch.minItems as number) >= 0) {
    arraySchema = arraySchema.min(branch.minItems as number, {
      message: `Expected array(min:${branch.minItems})`,
    })
  }
  const maxItems = Number.isInteger(branch.maxItems) && (branch.maxItems as number) >= 0
    ? (branch.maxItems as number)
    : DEFAULT_MAX_REPEATER_ITEMS
  return withEmptyPreprocessing(
    boundedArray(arraySchema.superRefine(rejectDuplicateRowIds), maxItems, `array(max:${maxItems})`),
    options.allowNull,
  )
}

/**
 * Compiles a Zod validation schema for group branches: a single object of named sub-fields.
 *
 * An empty group (see {@link isGroupValueEmpty}) is treated as absent, so an optional group never validates its
 * sub-fields and a required one fails top-level required detection. Unlike `withEmptyPreprocessing`, `null` is
 * also folded to `undefined` when `allowNull` is false, so a value read back (`cover: null`) can be re-sent.
 * On a partial write ({@link isPartialCompositeWrite}) only `null`, `undefined` and `''` count as absent.
 * A non-empty object with no declared key ({@link hasOnlyUnknownKeys}) is an error, never an absent group.
 *
 * @param branch - The group branch definition.
 * @param options - The resolved validation options.
 * @returns The compiled group schema.
 */
function groupSchema(branch: Branch, options: ResolvedOptions): z.ZodTypeAny {
  const fields = branch.fields ?? []
  const fallback = options.allowNull ? null : undefined
  const objectSchema = compositeObjectSchema(fields, subFieldOptions(branch, options))
  const isPartial = isPartialCompositeWrite(branch, options)
  const isAbsent = (value: unknown): boolean =>
    isPartial ? value === null || value === undefined || value === '' : isGroupValueEmpty(value, fields)
  const wrapped: z.ZodTypeAny = options.allowNull ? objectSchema.optional().nullable() : objectSchema.optional()
  return z.preprocess((val, ctx) => {
    if (hasOnlyUnknownKeys(val, fields)) {
      ctx.addIssue({ code: 'custom', message: `Expected group(keys:${fields.map((sub) => sub.alias).join('|')})` })
      return z.NEVER
    }
    return isAbsent(val) ? fallback : val
  }, wrapped)
}

/** Mapping of branch types to their respective schema compilation functions. */
const BRANCH_SCHEMA_BUILDERS: Record<string, (branch: Branch, options: ResolvedOptions) => z.ZodTypeAny> = {
  text: (branch, options) => textSchema(branch, options, options.allowNull),
  richtext: (_branch, options) => richtextSchema(options, options.allowNull),
  number: (branch, options) => numberSchema(branch, options.allowNull),
  boolean: (_branch, options) => booleanSchema(options.allowNull),
  date: (_branch, options) => dateSchema(options.allowNull),
  json: (_branch, options) => jsonSchema(options, options.allowNull),
  tags: (branch, options) => tagsSchema(branch, options.allowNull),
  file: (branch, options) => fileSchema(branch, options.allowNull),
  relation: (branch, options) => relationSchema(branch, options),
  repeater: (branch, options) => repeaterSchema(branch, options),
  group: (branch, options) => groupSchema(branch, options),
}

/**
 * Returns the appropriate Zod schema builder for a given branch based on its type.
 *
 * @param branch - The branch definition.
 * @param options - The resolved validation options.
 * @returns The compiled schema.
 */
export function schemaForBranch(branch: Branch, options: ResolvedOptions): z.ZodTypeAny {
  const builder = BRANCH_SCHEMA_BUILDERS[branch.type]
  if (!builder) {
    throw new Error(`Unhandled branch type: ${(branch as { type: string }).type}`)
  }
  return builder(branch, options)
}

/**
 * Compiles the schema of a localized branch or of a localized sub-field of a repeater or group.
 *
 * Accepts a plain value (→ default locale) or a locale dictionary, normalises it with
 * {@link toLocalizedPatch}, and validates every non-null locale value with the branch's base-type schema.
 * Output is a {@link LocalizedPatch}. Failures are reported at `<alias>.<locale>` for dictionary input
 * and at `<alias>` for a plain value, i.e. always at a path that exists in the client's payload.
 *
 * @param branch - A branch for which `isLocalizedBranch(branch)` is true.
 * @param options - The resolved validation options.
 * @param config - The project language configuration.
 * @returns The compiled localized schema.
 */
export function localizedSchema(branch: Branch, options: ResolvedOptions, config: LocaleConfig): z.ZodTypeAny {
  const valueSchema = schemaForBranch({ ...branch, localized: false }, { ...options, allowNull: false })
  return z.any().transform((raw, ctx) => {
    if (raw === null) {
      if (!options.allowNull) ctx.addIssue({ code: 'custom', message: 'Expected localized-value' })
      return null
    }
    const isDictionaryInput = isLocalizedWriteDictionary(raw, config)
    const patch = toLocalizedPatch(raw, config)
    const validated: LocalizedPatch = {}
    for (const [locale, localeValue] of Object.entries(patch)) {
      if (localeValue === null) {
        validated[locale] = null
        continue
      }
      const parsed = valueSchema.safeParse(localeValue)
      if (parsed.success) {
        validated[locale] = parsed.data
        continue
      }
      for (const issue of parsed.error.issues) {
        const innerPath = issue.path as (string | number)[]
        ctx.addIssue({
          code: 'custom',
          path: isDictionaryInput ? [locale, ...innerPath] : innerPath,
          // Keep the "Expected <type>" convention expectedFromIssue() relies on.
          message: issue.code === 'invalid_type' ? `Expected ${issue.expected}` : issue.message,
          params: (issue as { params?: Record<string, unknown> }).params,
        })
      }
    }
    return validated
  })
}
