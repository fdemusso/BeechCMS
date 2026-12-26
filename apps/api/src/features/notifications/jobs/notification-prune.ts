// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { SystemIdGenerator, type IClock } from '@beechcms/core'
import { D1NotificationRepository } from '../../../shared/db/repositories/d1-notification.repository'

/** Read notifications older than this are deleted. The table records no read time, so age is counted from creation. */
export const READ_NOTIFICATION_RETENTION_DAYS = 90

/** Rows deleted per run, so the first run on a large inbox stays a short query. Drains 12 000 rows a day. */
export const NOTIFICATION_PRUNE_BATCH = 500

/** True when the cron tick at `scheduledTimeMs` (UTC) falls on the first minute of an hour. */
export function isNotificationPruneTick(scheduledTimeMs: number): boolean {
  return new Date(scheduledTimeMs).getUTCMinutes() === 0
}

/**
 * Deletes read notifications past the retention window, oldest first. Unread ones are never deleted: nobody has
 * seen them yet. Stateless: a skipped tick is caught up by the next one.
 *
 * @returns How many notifications were deleted.
 */
export async function pruneReadNotifications(db: D1Database, clock: IClock): Promise<number> {
  const createdBefore = clock.nowSeconds() - READ_NOTIFICATION_RETENTION_DAYS * 86_400
  return new D1NotificationRepository(db, clock, SystemIdGenerator).deleteReadBefore(createdBefore, NOTIFICATION_PRUNE_BATCH)
}
