// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { RecentActivity } from "../types/dashboard.types"

/** Actions after which the entry is gone from the live list, or that touch many entries at once: no single page to open. */
const NO_DESTINATION_ACTIONS = new Set(["delete", "purge", "trash", "bulk_update", "export"])

/**
 * Where an activity row's target lives, or null when there is nowhere to go: only a single, still-existing
 * content entry has a page. Bulk operations name a count, not an entry.
 */
export function activityHref(activity: Pick<RecentActivity, "action" | "details" | "entity_type" | "entity_slug" | "entity_id">): string | null {
  if (activity.entity_type !== "content" || !activity.entity_slug || !activity.entity_id) return null
  if (NO_DESTINATION_ACTIONS.has(activity.action) || activity.details?.op === "bulk") return null
  return `/content/${activity.entity_slug}/${activity.entity_id}`
}

/**
 * What an activity row is about. `details` is a free-form JSON blob that the API stores exactly as
 * it received it, so a title or name is only used when it really is text: anything else would
 * reach React as an object child and throw while rendering the feed.
 */
export function activityTarget(activity: Pick<RecentActivity, "details" | "entity_slug" | "entity_id">): string {
  for (const key of ["title", "name"] as const) {
    const value = activity.details?.[key]
    if (typeof value === "string" && value) return value
  }
  return activity.entity_slug || activity.entity_id
}
