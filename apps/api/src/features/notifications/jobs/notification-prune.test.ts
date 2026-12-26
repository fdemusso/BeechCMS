// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import type { IClock } from '@beechcms/core'
import { D1TestDatabase } from '../../../../test/helpers/d1-test-database'
import {
  NOTIFICATION_PRUNE_BATCH,
  READ_NOTIFICATION_RETENTION_DAYS,
  isNotificationPruneTick,
  pruneReadNotifications,
} from './notification-prune'

const NOW = 1_700_000_000
const CUTOFF = NOW - READ_NOTIFICATION_RETENTION_DAYS * 86_400
const clock: IClock = { now: () => NOW * 1000, nowSeconds: () => NOW }

describe('isNotificationPruneTick', () => {
  it('fires once per hour, on the first minute', () => {
    const ticks = [0, 1, 30, 59].map((minute) => isNotificationPruneTick(Date.UTC(2026, 0, 1, 10, minute)))

    expect(ticks).toEqual([true, false, false, false])
  })
})

describe('pruneReadNotifications', () => {
  let db: D1TestDatabase

  beforeEach(() => {
    db = new D1TestDatabase()
  })

  const insert = (id: string, isRead: 0 | 1, createdAt: number) =>
    db
      .prepare("INSERT INTO notifications (id, title, message, is_read, created_at) VALUES (?, 'Title', 'Message', ?, ?)")
      .bind(id, isRead, createdAt)
      .run()

  const remainingIds = async () =>
    (await db.prepare('SELECT id FROM notifications ORDER BY id').all<{ id: string }>()).results.map((row) => row.id)

  it('deletes read notifications past the retention window and keeps recent and unread ones', async () => {
    await insert('old-read', 1, CUTOFF - 1)
    await insert('old-unread', 0, CUTOFF - 1)
    await insert('recent-read', 1, CUTOFF)

    const deleted = await pruneReadNotifications(db, clock)

    expect(deleted).toBe(1)
    expect(await remainingIds()).toEqual(['old-unread', 'recent-read'])
  })

  it('deletes at most one batch per run, oldest first', async () => {
    await db
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
         INSERT INTO notifications (id, title, message, is_read, created_at)
         SELECT 'n' || i, 'Title', 'Message', 1, ? - i FROM n`,
      )
      .bind(NOTIFICATION_PRUNE_BATCH + 1, CUTOFF)
      .run()

    const deleted = await pruneReadNotifications(db, clock)

    expect(deleted).toBe(NOTIFICATION_PRUNE_BATCH)
    expect(await remainingIds()).toEqual(['n1'])
  })
})
