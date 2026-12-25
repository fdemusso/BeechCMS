// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  hasLocalizedSubFields,
  isLocaleCode,
  isLocalizedBranch,
  type Branch,
  type LocaleConfig,
} from "@beechcms/core"
import {
  dictionaryOf,
  isBlankEditorValue,
  localeValue,
  localizedFieldState,
  parseJsonText,
  type LocalizedFieldState,
} from "@/lib/localized-value"

/**
 * @module entry-editor/lib/localized-form
 * How the Entry Editor holds and saves localized branches. `formData` keeps each localized value as stored (a locale
 * dictionary, or a legacy plain value); these helpers turn the locales the editor touched into a core `LocalizedPatch`.
 * Groups and repeaters keep the dictionaries of their localized sub-fields in the form too; their save patch is built
 * by `localized-composites.ts`. Pure: no React, no I/O.
 */

/** Locales the editor changed, per localized branch alias. Only these reach the save payload (patch semantics). */
export type TouchedLocales = Readonly<Record<string, readonly string[]>>

/** Per-locale completion of an entry: how many of its localized values hold something in that locale. */
export interface LocaleCompletion {
  readonly filled: number
  readonly total: number
}

/** A validation error as `PUT/POST /api/content…` return it (`errors[]`). */
export interface ApiFieldError {
  readonly field: string
  readonly message: string
}

function localizedBranchesOf(branches: readonly Branch[]): Branch[] {
  return branches.filter(isLocalizedBranch)
}

/** The form data the renderer shows: each localized branch replaced by its `locale` value; other values pass through. */
export function projectLocale(
  branches: readonly Branch[],
  formData: Record<string, unknown>,
  locale: string,
  config: LocaleConfig,
): Record<string, unknown> {
  const view: Record<string, unknown> = { ...formData }
  for (const branch of localizedBranchesOf(branches)) {
    if (Object.hasOwn(view, branch.alias)) view[branch.alias] = localeValue(branch, view[branch.alias], locale, config)
  }
  return view
}

/** Records that `locale` of `alias` was edited. Returns `touched` itself when already recorded. */
export function markTouched(touched: TouchedLocales, alias: string, locale: string): TouchedLocales {
  const locales = touched[alias] ?? []
  return locales.includes(locale) ? touched : { ...touched, [alias]: [...locales, locale] }
}

/**
 * The touched locales of values a create form opens with (an entry template, a Kanban column): every locale key of a
 * localized branch's dictionary. Pre-filled translations count as edits, so `buildLocalizedPatch` sends them.
 */
export function touchedLocalesOf(branches: readonly Branch[], values: Record<string, unknown>): TouchedLocales {
  const touched: Record<string, readonly string[]> = {}
  for (const branch of localizedBranchesOf(branches)) {
    if (!Object.hasOwn(values, branch.alias)) continue
    const dictionary = values[branch.alias]
    if (isRecord(dictionary)) touched[branch.alias] = Object.keys(dictionary)
  }
  return touched
}

/**
 * The localized half of a save payload: per localized branch, only the registered locales the editor touched, as
 * `{ [locale]: value }`, with a blank value sent as `null` (clears that locale only). A branch with no touched
 * locale is omitted: a top-level `null` would clear every locale, and an untouched blank default (empty doc, `{}`)
 * would be stored as a translation and stop the fallback chain.
 */
export function buildLocalizedPatch(
  branches: readonly Branch[],
  formData: Record<string, unknown>,
  touched: TouchedLocales,
  config: LocaleConfig,
): Record<string, Record<string, unknown>> {
  const patch: Record<string, Record<string, unknown>> = {}
  const registered = new Set(config.locales)
  for (const branch of localizedBranchesOf(branches)) {
    const locales = (touched[branch.alias] ?? []).filter((locale) => registered.has(locale))
    if (locales.length === 0) continue
    const entry: Record<string, unknown> = {}
    for (const locale of locales) {
      const value = localeValue(branch, formData[branch.alias], locale, config)
      entry[locale] = isBlankEditorValue(branch, value) ? null : parseJsonText(branch, value)
    }
    patch[branch.alias] = entry
  }
  return patch
}

/** The first touched translation of a localized json branch holding text that is not valid JSON, or `null`. */
export function findInvalidLocalizedJson(
  branches: readonly Branch[],
  formData: Record<string, unknown>,
  touched: TouchedLocales,
  config: LocaleConfig,
): { label: string; locale: string } | null {
  for (const branch of localizedBranchesOf(branches)) {
    if (branch.type !== "json") continue
    for (const locale of touched[branch.alias] ?? []) {
      const value = localeValue(branch, formData[branch.alias], locale, config)
      if (typeof value !== "string" || !value.trim()) continue
      try {
        JSON.parse(value)
      } catch {
        return { label: branch.label, locale }
      }
    }
  }
  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** One translatable value: a localized branch, or a localized sub-field of a group or of one repeater row. */
interface LocalizedSlot {
  readonly branch: Branch
  readonly stored: unknown
}

/** The sub-field slots of composites that hold a value in some locale: an optional blank one is never "partial". */
function filledSubFieldSlots(
  branches: readonly Branch[],
  formData: Record<string, unknown>,
  config: LocaleConfig,
): LocalizedSlot[] {
  return branches.filter(hasLocalizedSubFields).flatMap((composite) => {
    const value = formData[composite.alias]
    const rows: unknown[] = composite.type === "group" ? [value] : Array.isArray(value) ? value : []
    return rows.filter(isRecord).flatMap((row) =>
      (composite.fields ?? [])
        .filter(isLocalizedBranch)
        .map((branch) => ({ branch, stored: row[branch.alias] }))
        .filter(({ branch, stored }) =>
          Object.values(dictionaryOf(branch, stored, config)).some((entry) => !isBlankEditorValue(branch, entry))),
    )
  })
}

/** For every registered locale, how many of the seed's localized values are non-blank in it. */
export function localeCompletion(
  branches: readonly Branch[],
  formData: Record<string, unknown>,
  config: LocaleConfig,
): Record<string, LocaleCompletion> {
  const slots: LocalizedSlot[] = [
    ...localizedBranchesOf(branches).map((branch) => ({ branch, stored: formData[branch.alias] })),
    ...filledSubFieldSlots(branches, formData, config),
  ]
  const completion: Record<string, LocaleCompletion> = {}
  for (const locale of config.locales) {
    const filled = slots.filter(
      ({ branch, stored }) => !isBlankEditorValue(branch, localeValue(branch, stored, locale, config)),
    ).length
    completion[locale] = { filled, total: slots.length }
  }
  return completion
}

/** Fallback indicator state of every localized branch in `locale` (see {@link LocalizedFieldState}). */
export function localizedFieldStates(
  branches: readonly Branch[],
  formData: Record<string, unknown>,
  locale: string,
  config: LocaleConfig,
): Record<string, LocalizedFieldState> {
  const states: Record<string, LocalizedFieldState> = {}
  for (const branch of localizedBranchesOf(branches)) {
    states[branch.alias] = localizedFieldState(branch, formData[branch.alias], locale, config)
  }
  return states
}

/** `<group>.<sub>.<locale>…` or `<repeater>[n].<sub>.<locale>…`. */
const SUB_FIELD_LOCALE_PATH = /^([^.[\]]+)(\[\d+\])?\.([^.[\]]+)\.([^.[\]]+)/

/** The field path and locale of an error on one translation of a localized sub-field, or `null`. */
function subFieldTranslationOf(field: string, branches: readonly Branch[]): { path: string; locale: string } | null {
  const match = SUB_FIELD_LOCALE_PATH.exec(field)
  if (!match) return null
  const [, alias, row = "", subAlias, locale] = match
  const composite = branches.find((branch) => branch.alias === alias && hasLocalizedSubFields(branch))
  if (!composite || (composite.type === "repeater") !== (row !== "")) return null
  const sub = composite.fields?.find((candidate) => candidate.alias === subAlias)
  if (!sub || !isLocalizedBranch(sub) || !isLocaleCode(locale)) return null
  return { path: `${alias}${row}.${subAlias}`, locale }
}

/**
 * Maps API validation errors to field aliases. A `<alias>.<locale>…` path on a localized branch or sub-field
 * (dictionary input, `localizedSchema`) is shown on its field, prefixed by the upper-cased locale. Any other path
 * is kept verbatim.
 */
export function foldFieldErrors(errors: readonly ApiFieldError[], branches: readonly Branch[]): Record<string, string> {
  const localizedAliases = new Set(localizedBranchesOf(branches).map((branch) => branch.alias))
  const mapped: Record<string, string> = {}
  for (const { field, message } of errors) {
    const [alias, locale] = field.split(".")
    const translation = localizedAliases.has(alias) && isLocaleCode(locale)
      ? { path: alias, locale }
      : subFieldTranslationOf(field, branches)
    if (translation) {
      mapped[translation.path] = `${translation.locale.toUpperCase()}: ${message}`
    } else {
      mapped[field] = message
    }
  }
  return mapped
}
