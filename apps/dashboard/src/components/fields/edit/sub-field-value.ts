// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isLocalizedBranch, type Branch } from "@beechcms/core"
import { withLocaleValue } from "@/lib/localized-value"
import type { FieldLocalization } from "../types"

/**
 * A copy of a composite's `record` with sub-field `alias` set to `next`. A localized sub-field is written under the
 * active locale, keeping every other stored one.
 */
export function withSubFieldValue(
  fields: readonly Branch[],
  record: Readonly<Record<string, unknown>>,
  alias: string,
  next: unknown,
  localization: FieldLocalization | undefined,
): Record<string, unknown> {
  const sub = fields.find((field) => field.alias === alias)
  const value = sub && localization && isLocalizedBranch(sub)
    ? withLocaleValue(sub, record[alias], localization.activeLocale, next, localization.config)
    : next
  return { ...record, [alias]: value }
}
