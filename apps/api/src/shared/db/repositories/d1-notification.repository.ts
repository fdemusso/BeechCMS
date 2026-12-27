// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type {
  CreateNotificationRecord,
  INotificationRepository,
  NotificationRecord,
  NotificationScope,
  NotificationType,
  IClock,
  IIdGenerator,
} from '@beechcms/core'

interface NotificationRow {
  id: string
  title: string
  message: string
  type: string
  is_read: number
  created_at: number
}

/** SQL condition of a scope. The list travels as one JSON parameter, so its length never meets D1's bind limit. */
function scopeCondition(scope: NotificationScope): { sql: string; params: string[] } {
  if (scope === 'all') return { sql: '1 = 1', params: [] }
  return { sql: 'seed_slug IN (SELECT value FROM json_each(?))', params: [JSON.stringify(scope)] }
}

/**
 * D1-backed implementation of {@link INotificationRepository}.
 */
export class D1NotificationRepository implements INotificationRepository {
  constructor(
    private readonly database: D1Database,
    private readonly clock: IClock,
    private readonly idGenerator: IIdGenerator,
  ) {}

  async list(limit: number, scope: NotificationScope): Promise<NotificationRecord[]> {
    const condition = scopeCondition(scope)
    const queryResult = await this.database
      .prepare(
        `SELECT id, title, message, type, is_read, created_at
           FROM notifications
           WHERE ${condition.sql}
           ORDER BY created_at DESC
           LIMIT ?`
      )
      .bind(...condition.params, limit)
      .all<NotificationRow>()

    return (queryResult.results ?? []).map(mapRowToRecord)
  }

  async create(record: CreateNotificationRecord): Promise<string> {
    // A deterministic id lets the primary key reject a repeated event atomically.
    const generatedId = record.dedupeKey ? `dedupe:${record.dedupeKey}` : this.idGenerator.uuid()
    const safeType = Object.hasOwn(record, 'type') && record.type ? record.type : 'info'
    const safeTitle = Object.hasOwn(record, 'title') && typeof record.title === 'string' ? record.title : ''
    const safeMessage = Object.hasOwn(record, 'message') && typeof record.message === 'string' ? record.message : ''
    await this.database
      .prepare(
        `INSERT INTO notifications (id, title, message, type, seed_slug)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO NOTHING`
      )
      .bind(generatedId, safeTitle, safeMessage, safeType, record.seedSlug ?? null)
      .run()
    return generatedId
  }

  async markRead(notificationId: string, scope: NotificationScope): Promise<boolean> {
    return this.setRead(notificationId, 1, scope)
  }

  async markUnread(notificationId: string, scope: NotificationScope): Promise<boolean> {
    return this.setRead(notificationId, 0, scope)
  }

  private async setRead(notificationId: string, isRead: 0 | 1, scope: NotificationScope): Promise<boolean> {
    const condition = scopeCondition(scope)
    const result = await this.database
      .prepare(`UPDATE notifications SET is_read = ${isRead} WHERE id = ? AND ${condition.sql}`)
      .bind(notificationId, ...condition.params)
      .run()
    return result.meta.changes > 0
  }

  async markAllRead(): Promise<void> {
    await this.database.prepare('UPDATE notifications SET is_read = 1').run()
  }

  async delete(notificationId: string): Promise<boolean> {
    const result = await this.database
      .prepare('DELETE FROM notifications WHERE id = ?')
      .bind(notificationId)
      .run()
    return result.meta.changes > 0
  }

  /**
   * Deletes up to `limit` read notifications created before `createdBefore` (unix seconds), oldest first.
   * Not part of {@link INotificationRepository}: only the scheduled job needs it.
   */
  async deleteReadBefore(createdBefore: number, limit: number): Promise<number> {
    const result = await this.database
      .prepare(
        `DELETE FROM notifications
          WHERE id IN (
            SELECT id FROM notifications
             WHERE is_read = 1 AND created_at < ?
             ORDER BY created_at
             LIMIT ?
          )`
      )
      .bind(createdBefore, limit)
      .run()
    return result.meta.changes
  }
}

function mapRowToRecord(row: NotificationRow): NotificationRecord {
  const safeType = Object.hasOwn(row, 'type') && row.type ? row.type : 'info'
  return {
    id: Object.hasOwn(row, 'id') ? row.id : '',
    title: Object.hasOwn(row, 'title') ? row.title : '',
    message: Object.hasOwn(row, 'message') ? row.message : '',
    type: safeType as NotificationType,
    isRead: Object.hasOwn(row, 'is_read') ? row.is_read === 1 : false,
    createdAt: Object.hasOwn(row, 'created_at') ? row.created_at : 0,
  }
}
