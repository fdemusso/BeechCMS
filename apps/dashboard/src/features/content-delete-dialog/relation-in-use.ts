// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { TFunction } from "i18next"
import { isApiError } from "@/lib/http/api-error"
import { referencingEntriesPath } from "@/lib/references-param"

/** The part of a `relation-in-use` problem that names what still points to an entry. */
export interface ReferenceProblem {
  type?: string
  errors?: { field?: string; received?: string; references?: { active: number; trashed: number } }[]
}

/** `trash` = reversible move to the Trash; `purge` = irreversible erasure (GDPR path). */
export type ContentDeleteMode = "trash" | "purge"

/** Entries of one relation that block a deletion. */
export interface BlockingReference {
  /** `<seed>.<alias>`. */
  field: string
  seedSlug: string
  alias: string
  active: number
  trashed: number
}

/** A bulk deletion that left some entries where they were, with what the server answered for each. */
export class BulkDeleteError extends Error {
  readonly problems: (ReferenceProblem | null)[]

  constructor(message: string, problems: (ReferenceProblem | null)[]) {
    super(message)
    this.name = "BulkDeleteError"
    this.problems = problems
  }
}

/** The problem bodies a failed deletion carries. */
export function problemsOf(error: unknown): (ReferenceProblem | null)[] {
  if (error instanceof BulkDeleteError) return error.problems
  return isApiError(error) ? [error.data] : []
}

/** What blocks the deletion, one item per relation with its entries summed across `problems`. */
export function blockingReferences(problems: (ReferenceProblem | null)[]): BlockingReference[] {
  const byField = new Map<string, BlockingReference>()
  for (const problem of problems) {
    if (!problem?.type?.endsWith("relation-in-use")) continue
    for (const { field, references } of problem.errors ?? []) {
      if (!field || !references) continue
      const separator = field.indexOf(".")
      const total = byField.get(field) ?? {
        field,
        seedSlug: field.slice(0, separator),
        alias: field.slice(separator + 1),
        active: 0,
        trashed: 0,
      }
      total.active += references.active
      total.trashed += references.trashed
      byField.set(field, total)
    }
  }
  return [...byField.values()]
}

/** One translated sentence naming the relations that block the deletion; null when none does. */
export function relationInUseMessage(t: TFunction, references: BlockingReference[], mode: ContentDeleteMode): string | null {
  if (references.length === 0) return null
  const list = references.map(({ field, active, trashed }) => `${field} (${active + trashed})`).join(", ")
  return t(mode === "trash" ? "content.deleteDialog.relationInUseTrash" : "content.deleteDialog.relationInUse", { references: list })
}

export interface ReferenceLink {
  label: string
  to: string
}

/** Where the blocking entries can be seen: the list for the active ones, the Trash for the others. */
export function referenceLinks(t: TFunction, references: BlockingReference[], targetId?: string): ReferenceLink[] {
  return references.flatMap(({ field, seedSlug, alias, active, trashed }) => [
    ...(active > 0
      ? [{ label: t("content.deleteDialog.showReferences", { field, total: active }), to: referencingEntriesPath(seedSlug, alias, targetId) }]
      : []),
    ...(trashed > 0
      ? [{ label: t("content.deleteDialog.showTrashedReferences", { field, total: trashed }), to: `/content/${seedSlug}/trash` }]
      : []),
  ])
}
