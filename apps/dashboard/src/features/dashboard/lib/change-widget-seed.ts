// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

const SEED_BOUND_OPTIONS = ["formula", "groupColumn", "column", "columns", "orderByColumn", "filters"] as const

/** Sets the content type of a widget, dropping the options that name fields of the previous one. */
export function changeWidgetSeed<C extends { seedSlug?: string }>(config: C, seedSlug: string): C {
  const next: C & Record<string, unknown> = { ...config, seedSlug }
  for (const option of SEED_BOUND_OPTIONS) delete next[option]
  return next
}
