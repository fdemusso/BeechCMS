// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * When the editor form takes values from outside. The rule: a form takes its values when it is opened; after
 * that, newer server data reaches it only while the user has changed nothing. The values and the version they
 * are saved against (`If-Match`) always come from the same load.
 */

/** What the form is open on. While these stay the same it is the same form, whatever the server answers. */
export interface FormOpening {
  /** Counts the times the dialog was opened again: a reopened dialog starts over. */
  reopened: number
  schemaSlug: string
  entryId: string | undefined
  /** Whether the form edits a draft. */
  draftContext: boolean
}

/** The part of a content entry the form is built from. */
export interface ServerEntry {
  slug?: string | null
  status?: string | null
  updated_at?: unknown
  data?: Record<string, unknown>
}

/** An opened form and the server data its values came from. */
export interface LoadedForm {
  opening: FormOpening
  entry: ServerEntry
  draft: Record<string, unknown> | undefined
}

function isSameOpening(a: FormOpening, b: FormOpening): boolean {
  return (
    a.reopened === b.reopened &&
    a.schemaSlug === b.schemaSlug &&
    a.entryId === b.entryId &&
    a.draftContext === b.draftContext
  )
}

/**
 * True when an existing entry's form takes `next` as its values: when the form opens, and later only while
 * nothing was changed. `loaded` is what the form holds now, `null` before the first load.
 */
export function shouldLoadServerValues(loaded: LoadedForm | null, next: LoadedForm, isDirty: boolean): boolean {
  if (loaded === null || !isSameOpening(loaded.opening, next.opening)) return true
  return !isDirty && (loaded.entry !== next.entry || loaded.draft !== next.draft)
}

/** The form's values for an existing entry: the live values, with the draft being edited laid over them. */
export function formFromServer(entry: ServerEntry, draft: Record<string, unknown> | undefined) {
  const live = entry.data ?? {}
  return {
    values: draft ? { ...live, ...draft } : live,
    status: entry.status ?? "draft",
    slug: entry.slug ?? "",
  }
}
