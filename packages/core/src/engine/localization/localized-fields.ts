// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * @module engine/localization/localizedFields
 * Localization across the fields of a seed: localized branches, and the localized sub-fields of groups and
 * repeaters. Single-value primitives live in `localization.ts`.
 */

import type { Branch, Seed } from '../types.js'
import { isCompositeBranch, isGroupValueEmpty } from '../validation/composite-branch.js'
import { isPlainObject } from '../validation/primitives.js'
import { REPEATER_ROW_ID_KEY } from '../validation/repeater-rows.js'
import {
  applyLocalizedPatch,
  asLocaleDictionary,
  isLocalizedBranch,
  resolveLocalizedValue,
  type LocaleConfig,
} from './localization.js'

type ValueObject = Record<string, unknown>

/** True when a group or repeater declares at least one localized sub-field. */
export function hasLocalizedSubFields(branch: Pick<Branch, 'type' | 'fields'>): boolean {
  return isCompositeBranch(branch) && (branch.fields ?? []).some(isLocalizedBranch)
}

/** True when the stored value of the branch depends on language: a localized branch, or a composite with localized sub-fields. */
export function carriesLocalizedContent(branch: Pick<Branch, 'type' | 'localized' | 'fields'>): boolean {
  return isLocalizedBranch(branch) || hasLocalizedSubFields(branch)
}

/** Aliases of the branches a write carries whose value depends on language — merged rather than replaced. */
export function localizedAliasesIn(seed: Pick<Seed, 'branches'>, data: Record<string, unknown>): string[] {
  return seed.branches
    .filter((branch) => carriesLocalizedContent(branch) && Object.hasOwn(data, branch.alias) && data[branch.alias] !== undefined)
    .map((branch) => branch.alias)
}

/**
 * The written object (a group or a repeater row) with each localized sub-field merged into the stored one.
 * A sub-field left without translations is removed rather than stored as `null`, so exports stay importable.
 */
function mergeSubFields(
  fields: readonly Branch[],
  stored: unknown,
  written: ValueObject,
  config: LocaleConfig,
): ValueObject {
  const storedObject = isPlainObject(stored) ? stored : {}
  const merged: ValueObject = { ...written }
  for (const sub of fields) {
    if (!isLocalizedBranch(sub)) continue
    const value = written[sub.alias] === undefined
      ? storedObject[sub.alias]
      : applyLocalizedPatch(sub, storedObject[sub.alias], written[sub.alias], config)
    if (value === undefined || value === null) delete merged[sub.alias]
    else merged[sub.alias] = value
  }
  return merged
}

function mergeGroup(branch: Branch, stored: unknown, written: unknown, config: LocaleConfig): unknown {
  if (!isPlainObject(written)) return written
  const fields = branch.fields ?? []
  const merged = mergeSubFields(fields, stored, written, config)
  return isGroupValueEmpty(merged, fields) ? null : merged
}

/** The written list decides which rows exist and in what order; `_id` alone pairs a row with its stored one. */
function mergeRows(branch: Branch, stored: unknown, written: unknown, config: LocaleConfig): unknown {
  if (!Array.isArray(written)) return written
  const storedRows = new Map<unknown, ValueObject>()
  for (const row of Array.isArray(stored) ? stored : []) {
    if (isPlainObject(row) && typeof row[REPEATER_ROW_ID_KEY] === 'string') storedRows.set(row[REPEATER_ROW_ID_KEY], row)
  }
  return written.map((row: unknown) =>
    isPlainObject(row) ? mergeSubFields(branch.fields ?? [], storedRows.get(row[REPEATER_ROW_ID_KEY]), row, config) : row,
  )
}

/**
 * Returns `data` with every localized value it carries merged into `stored`: localized branches via
 * {@link applyLocalizedPatch}, and the localized sub-fields of groups and repeater rows (paired by `_id`) the
 * same way. Other keys pass through untouched. `stored` is the entry's current values (`null` on create, which
 * only compacts). Returns `data` itself when `config` is undefined or no such branch is written.
 */
export function mergeLocalizedFields(
  seed: Pick<Seed, 'branches'>,
  stored: Record<string, unknown> | null,
  data: Record<string, unknown>,
  config: LocaleConfig | undefined,
): Record<string, unknown> {
  if (!config) return data
  const aliases = localizedAliasesIn(seed, data)
  if (aliases.length === 0) return data
  const merged: Record<string, unknown> = { ...data }
  for (const branch of seed.branches) {
    if (!aliases.includes(branch.alias)) continue
    const merge = isLocalizedBranch(branch) ? applyLocalizedPatch : branch.type === 'group' ? mergeGroup : mergeRows
    merged[branch.alias] = merge(branch, stored?.[branch.alias], data[branch.alias], config)
  }
  return merged
}

/** Copy of `data` with every localized value it carries, at top level or in a composite, passed through `transform`. */
function mapLocalizedValues(
  seed: Pick<Seed, 'branches'>,
  data: Record<string, unknown>,
  transform: (branch: Branch, value: unknown) => unknown,
): Record<string, unknown> {
  const mapped: Record<string, unknown> = { ...data }
  for (const branch of seed.branches) {
    if (!carriesLocalizedContent(branch) || !Object.hasOwn(mapped, branch.alias)) continue
    const value = mapped[branch.alias]
    if (isLocalizedBranch(branch)) {
      mapped[branch.alias] = transform(branch, value)
      continue
    }
    const mapObject = (item: unknown): unknown => {
      if (!isPlainObject(item)) return item
      const copy = { ...item }
      for (const sub of branch.fields ?? []) {
        if (isLocalizedBranch(sub) && Object.hasOwn(copy, sub.alias)) copy[sub.alias] = transform(sub, copy[sub.alias])
      }
      return copy
    }
    if (branch.type === 'group') mapped[branch.alias] = mapObject(value)
    else if (Array.isArray(value)) mapped[branch.alias] = value.map(mapObject)
  }
  return mapped
}

/**
 * Returns a copy of `data` with every localized branch and sub-field resolved to `locale` (default: the default
 * locale) via {@link resolveLocalizedValue}. Returns `data` itself when `config` is undefined.
 */
export function resolveLocalizedFields(
  seed: Pick<Seed, 'branches'>,
  data: Record<string, unknown>,
  config: LocaleConfig | undefined,
  locale?: string,
): Record<string, unknown> {
  if (!config) return data
  const target = locale ?? config.defaultLocale
  return mapLocalizedValues(seed, data, (branch, value) => resolveLocalizedValue(branch, value, target, config))
}

/** Returns a copy of `data` with every localized branch and sub-field passed through {@link asLocaleDictionary}. */
export function asLocaleDictionaries(
  seed: Pick<Seed, 'branches'>,
  data: Record<string, unknown>,
  config: LocaleConfig,
): Record<string, unknown> {
  return mapLocalizedValues(seed, data, (branch, value) => asLocaleDictionary(branch, value, config))
}
