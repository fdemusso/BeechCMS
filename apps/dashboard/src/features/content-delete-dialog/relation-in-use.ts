// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { TFunction } from "i18next"

/** The part of a `relation-in-use` problem that names what still points to an entry. */
export interface ReferenceProblem {
  type?: string
  errors?: { field?: string; received?: string }[]
}

/**
 * One translated sentence naming the relations that block the deletion, with the referencing rows
 * summed across `problems`; null when none of them is a `relation-in-use`.
 */
export function relationInUseMessage(t: TFunction, problems: (ReferenceProblem | null)[]): string | null {
  const totals = new Map<string, number>()
  for (const problem of problems) {
    if (!problem?.type?.endsWith("relation-in-use")) continue
    for (const { field, received } of problem.errors ?? []) {
      if (field) totals.set(field, (totals.get(field) ?? 0) + (Number.parseInt(received ?? "", 10) || 0))
    }
  }
  if (totals.size === 0) return null

  const references = [...totals].map(([field, total]) => `${field} (${total})`).join(", ")
  return t("content.deleteDialog.relationInUse", { references })
}
