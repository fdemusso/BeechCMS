// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { IActivityLogRepository, IClock, ISiteSettingsRepository } from '@beechcms/core'

/** Rows deleted per category and run, so the first run on a large log stays a short query. Drains 12 000 a day each. */
export const ACTIVITY_LOG_PRUNE_BATCH = 500

/** Kept apart from the minutes the other hourly jobs run at. */
const PRUNE_MINUTE = 41

/** True when the cron tick at `scheduledTimeMs` (UTC) is the hourly one of this job. */
export function isActivityLogPruneTick(scheduledTimeMs: number): boolean {
  return new Date(scheduledTimeMs).getUTCMinutes() === PRUNE_MINUTE
}

export interface ActivityLogPruneDependencies {
  activityLogRepository: Pick<IActivityLogRepository, 'deleteOlderThan'>
  siteSettingsRepository: Pick<ISiteSettingsRepository, 'getAll'>
  clock: IClock
}

/**
 * Deletes the activity entries past the configured periods, oldest first. Routine entries and security entries have
 * a period each, and a period of `0` keeps that category forever. Stateless: a skipped tick is caught up by the next.
 *
 * @returns How many entries were deleted.
 * @throws If the site settings cannot be read; nothing is deleted in that case.
 */
export async function pruneActivityLog(deps: ActivityLogPruneDependencies): Promise<number> {
  // No fallback on failure: nothing may be deleted without knowing what the administrator chose.
  const settings = await deps.siteSettingsRepository.getAll()
  const periods = [
    { category: 'routine', days: settings.activityRetentionDays },
    { category: 'security', days: settings.securityActivityRetentionDays },
  ] as const

  let deleted = 0
  for (const { category, days } of periods) {
    if (days === 0) continue
    deleted += await deps.activityLogRepository.deleteOlderThan({
      category,
      createdBefore: deps.clock.nowSeconds() - days * 86_400,
      limit: ACTIVITY_LOG_PRUNE_BATCH,
    })
  }
  return deleted
}
