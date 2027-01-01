// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { isEffectivelyEmpty, isGroupValueEmpty } from "@beechcms/core"
import type { Branch, Seed } from "@beechcms/core"
import { untouchedValue } from "@/components/fields"
import type { BulkFieldValue, BulkMultiRelMode } from "@/features/content-management"
import { hasInvalidJsonText, parseJsonFieldValue } from "@/lib/json-field-value"

/** The field being edited and its value so far. `id` changes with every choice, also of the same field again. */
interface Selection {
  id: number
  alias: string
  value: unknown
}

function isMultiRelBranch(branch: Branch): boolean {
  return branch.type === "relation" && (branch as { multiple?: boolean }).multiple === true
}

/** True when writing `value` leaves the field without a value. */
function isEmptyFor(branch: Branch, value: unknown): boolean {
  return branch.type === "group"
    ? isGroupValueEmpty(value, branch.fields ?? [])
    : isEffectivelyEmpty(value, branch.type)
}

/** What the chosen value means for the chosen field. */
function describeValue(branch: Branch | null, value: unknown, mode: BulkMultiRelMode) {
  if (!branch) return { isMulti: false, isValueEmpty: true, isInvalidJson: false, isReady: false }
  const isMulti = isMultiRelBranch(branch)
  const isValueEmpty = isEmptyFor(branch, value)
  const isInvalidJson = hasInvalidJsonText(branch, value)
  // Adding or removing nothing changes nothing; replacing with nothing clears, which the confirm step says.
  const changesNothing = isMulti && mode !== "replace" && isValueEmpty
  return { isMulti, isValueEmpty, isInvalidJson, isReady: !changesNothing && !isInvalidJson }
}

/** The field a bulk edit writes, the value being typed for it and whether that value can be sent. */
export function useBulkEditSelection(seed: Seed) {
  const [{ id, alias, value }, setSelection] = React.useState<Selection>({ id: 0, alias: "", value: null })
  const [multiMode, setMultiMode] = React.useState<BulkMultiRelMode>("replace")

  const branch = React.useMemo(
    () => seed.branches.find((candidate) => candidate.alias === alias) ?? null,
    [seed.branches, alias]
  )
  const description = describeValue(branch, value, multiMode)

  // A value belongs to the field it was typed for: switching field starts it over. An empty alias selects none.
  const select = (nextAlias: string) => {
    const next = seed.branches.find((candidate) => candidate.alias === nextAlias)
    setMultiMode("replace")
    setSelection((current) => ({ id: current.id + 1, alias: nextAlias, value: next ? untouchedValue(next) : null }))
  }

  // An editor can answer after its field was replaced (an upload that ends late): only the current one may write.
  const setValue = React.useCallback(
    (next: unknown) => setSelection((current) => (current.id === id ? { ...current, value: next } : current)),
    [id]
  )

  /** The value as the API takes it. */
  const toPayload = (target: Branch): BulkFieldValue =>
    description.isMulti
      ? { mode: multiMode, value: (value as string[]) ?? [] }
      : parseJsonFieldValue(target, value, null)

  return { id, branch, value, multiMode, setMultiMode, select, setValue, toPayload, ...description }
}
