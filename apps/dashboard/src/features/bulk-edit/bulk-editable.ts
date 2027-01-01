// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { carriesLocalizedContent, resolvePolicies, type Branch } from "@beechcms/core"

/** True when one value can be written to this field in many entries: it is visible, not encrypted and not localized. */
export function isBulkEditable(branch: Branch): boolean {
  // The API refuses localized fields and sub-fields in bulk edit (it cannot merge one value into every locale).
  if (carriesLocalizedContent(branch)) return false
  const { visibility, privacy } = resolvePolicies(branch)
  if (visibility === "hidden") return false
  if (privacy !== "plain") return false
  return true
}
