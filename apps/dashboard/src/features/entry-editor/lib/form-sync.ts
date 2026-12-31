// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * When the editor form takes values from outside. The rule: a form takes its values when it is opened; after
 * that, newer server data reaches it only while the user has changed nothing. The values and the version they
 * are saved against (`If-Match`) always come from the same load. A draft form opens only once the draft query
 * has settled, so it never starts on the live values of an entry that has a draft. A new entry's form starts
 * over only when it is opened again or opened on other values, never because its content type changed.
 */

import type { ApiFieldError } from "./localized-form"

/** What the form is open on. While these stay the same it is the same form, whatever the server answers. */
export interface FormOpening {
  /** Counts the times the dialog was opened again: a reopened dialog starts over. */
  reopened: number
  schemaSlug: string
  entryId: string | undefined
  /** Whether the form edits a draft. */
  draftContext: boolean
  /** The values a new entry or a template opens with, compared by identity. */
  values?: Record<string, unknown>
  /** The field errors a new entry opens with, compared by identity. */
  errors?: readonly ApiFieldError[]
}

/** The part of a content entry the form is built from. */
export interface ServerEntry {
  slug?: string | null
  status?: string | null
  updated_at?: unknown
  data?: Record<string, unknown>
}

/** The part of a pending draft the form is built from. */
export interface ServerDraft {
  data: Record<string, unknown>
  updated_at: number
}

/** The opened form and what its values came from. */
export interface LoadedForm {
  opening: FormOpening
  /** Set by the form of an existing entry. */
  entry?: ServerEntry
  draft?: ServerDraft
  /** The version this form's own save gave the draft. */
  savedVersion?: number
  /** The fields a new entry's form was built with. */
  branches?: unknown
}

function isSameOpening(a: FormOpening, b: FormOpening): boolean {
  return (
    a.reopened === b.reopened &&
    a.schemaSlug === b.schemaSlug &&
    a.entryId === b.entryId &&
    a.draftContext === b.draftContext &&
    a.values === b.values &&
    a.errors === b.errors
  )
}

/** True when the form on screen already holds the values of `opening`. */
export function isFormOpen(loaded: LoadedForm | null, opening: FormOpening): boolean {
  return loaded !== null && isSameOpening(loaded.opening, opening)
}

/** The draft to build the form from, once the draft query allows it. */
export type ResolvedDraft =
  | { state: "loading" }
  | { state: "failed"; message: string }
  | { state: "ready"; draft: ServerDraft | undefined }

export function resolveDraft(query: {
  draftContext: boolean
  isOpen: boolean
  data: ServerDraft | undefined
  error: unknown
  /** The API answered that there is no draft: an entry that was never published, or never edited as one. */
  isNotFound: boolean
  isPending: boolean | undefined
  isFetching: boolean | undefined
}): ResolvedDraft {
  const { draftContext, isOpen, data, error, isNotFound, isPending, isFetching } = query
  if (!draftContext) return { state: "ready", draft: undefined }
  // A cached draft may be behind the server: the form waits for the answer before it opens on one.
  if (!isOpen && (isPending || isFetching)) return { state: "loading" }
  if (isNotFound) return { state: "ready", draft: undefined }
  if (!isOpen && data === undefined && error) {
    return { state: "failed", message: error instanceof Error ? error.message : String(error) }
  }
  return { state: "ready", draft: data }
}

/**
 * True when an existing entry's form takes `next` as its values: when the form opens, and later only while
 * nothing was changed. `loaded` is what the form holds now, `null` before the first load.
 */
export function shouldLoadServerValues(
  loaded: LoadedForm | null,
  next: LoadedForm & { entry: ServerEntry },
  isDirty: boolean,
): boolean {
  if (loaded === null || !isFormOpen(loaded, next.opening)) return true
  // A draft older than the one this form saved is a cache the refetch has not replaced yet.
  if (loaded.savedVersion !== undefined && (next.draft?.updated_at ?? 0) < loaded.savedVersion) return false
  return !isDirty && (loaded.entry !== next.entry || loaded.draft !== next.draft)
}

/** The draft version the form's values are saved against; `null` when the entry had no draft. */
export function draftVersion(loaded: LoadedForm | null): number | null {
  return loaded?.savedVersion ?? loaded?.draft?.updated_at ?? null
}

/**
 * What a new entry's form does: `start` from its opening values, `extend` itself with the fields its content
 * type gained or changed, or `keep` what it holds.
 */
export function newFormStep(loaded: LoadedForm | null, opening: FormOpening, branches: unknown): "start" | "extend" | "keep" {
  if (loaded === null || !isFormOpen(loaded, opening)) return "start"
  return loaded.branches === branches ? "keep" : "extend"
}

/** The form's values for an existing entry: the live values, with the draft being edited laid over them. */
export function formFromServer(entry: ServerEntry, draft: ServerDraft | undefined) {
  const live = entry.data ?? {}
  return {
    values: draft ? { ...live, ...draft.data } : live,
    status: entry.status ?? "draft",
    slug: entry.slug ?? "",
  }
}
