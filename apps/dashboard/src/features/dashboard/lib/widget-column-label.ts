// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { TFunction } from "i18next"
import type { Seed } from "@beechcms/core"

const SYSTEM_COLUMN_LABEL_KEYS: Readonly<Record<string, string>> = {
  id: "dashboard.builder.config.systemColumns.id",
  slug: "content.table.slug",
  status: "content.table.status",
  created_at: "content.table.created",
  updated_at: "content.table.updated",
}

/** The name a column has in the pickers of the settings sheet. */
export function widgetColumnLabel(seed: Seed, alias: string, t: TFunction): string {
  const branch = seed.branches.find((candidate) => candidate.alias === alias)
  if (branch) return branch.label
  const key = SYSTEM_COLUMN_LABEL_KEYS[alias]
  return key ? t(key) : alias
}
