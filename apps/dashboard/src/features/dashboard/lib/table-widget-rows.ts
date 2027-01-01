// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { resolvePolicies, type Seed } from "@beechcms/core"
import type { WidgetListEntry } from "@beechcms/widget-sdk"
import type { ContentEntry } from "@/lib/dynamic-columns"

const DEFAULT_COLUMN_COUNT = 4

/** The columns the table shows: the configured ones the viewer may read, in that order, or the first four of the seed. */
export function tableColumnAliases(seed: Seed, configured: readonly string[] | undefined): string[] {
  const visible = seed.branches.filter((branch) => resolvePolicies(branch).visibility === "full").map((branch) => branch.alias)
  if (!configured?.length) return visible.slice(0, DEFAULT_COLUMN_COUNT)
  return configured.filter((alias) => visible.includes(alias))
}

/** The widget API returns an entry flat; the content table reads its fields from `data`. */
export function toContentEntry({ id, slug, status, createdAt, updatedAt, ...data }: WidgetListEntry): ContentEntry {
  return { id, slug, status, data, created_at: createdAt, updated_at: updatedAt }
}
