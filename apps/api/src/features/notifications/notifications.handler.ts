// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { Hono, type Context } from 'hono'
import { GLOBAL_SCOPE, hasPermission, type NotificationScope } from '@beechcms/core'
import type { Env, Variables } from '../../types'
import { resolveEffectivePermissions } from '../../shared/rbac/effective-permissions'
import { filterSeedsByPermission } from '../../shared/rbac/scoped-projection'

const NOTIFICATION_LIST_LIMIT = 50

/**
 * Weak ETag over the exact payload the client would render. Aggregates such as
 * count / newest timestamp / read total are not a function of the list content,
 * so distinct inbox states could share a tag and be served a stale 304.
 */
async function buildListEtag(limit: number, payload: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${limit}:${payload}`))
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `W/"${hex.slice(0, 32)}"`
}

/**
 * RFC 9110 §13.1.2: `If-None-Match` is `*` or a comma-separated list of entity-tags, compared
 * weakly, so a proxy that strips or adds the `W/` prefix still revalidates.
 */
function matchesIfNoneMatch(headerValue: string | undefined, etagValue: string): boolean {
  if (!headerValue) return false
  const opaqueTag = (tag: string) => tag.trim().replace(/^W\//, '')
  const current = opaqueTag(etagValue)
  return headerValue.split(',').some((candidate) => candidate.trim() === '*' || opaqueTag(candidate) === current)
}

/** A notification quotes entry titles, so a caller sees only those about content types they may read. */
async function notificationScope(context: Context<{ Bindings: Env; Variables: Variables }>): Promise<NotificationScope> {
  const effective = await resolveEffectivePermissions(context)
  if (hasPermission(effective, 'content:read', GLOBAL_SCOPE)) return 'all'
  return filterSeedsByPermission(context.get('seedRegistry').all(), effective, 'content:read').map((seed) => seed.slug)
}

/**
 * Notifications Feature Handler.
 *
 * Manages retrieval, mark read/unread, and deletion of system notifications.
 * All persistence goes through the {@link INotificationRepository} injected
 * by `repositoryMiddleware`. The handler owns the HTTP concerns only:
 * ETag negotiation, status codes, error mapping.
 *
 * Registered as one method chain so `AppType` carries the response types to the dashboard.
 */
const notificationsApp = new Hono<{ Bindings: Env; Variables: Variables }>()
  /**
   * GET /notifications
   *
   * Returns the most recent notifications. The ETag is derived from the list
   * itself (capped at {@link NOTIFICATION_LIST_LIMIT}), so an unchanged inbox
   * returns 304 without re-sending the body and any visible change busts it.
   */
  .get('/notifications', async (context) => {
    try {
      const notifications = await context.get('notificationRepository').list(NOTIFICATION_LIST_LIMIT, await notificationScope(context))
      // `context.json` serialises with the same JSON.stringify, so the tag matches the bytes sent.
      const etagValue = await buildListEtag(NOTIFICATION_LIST_LIMIT, JSON.stringify(notifications))

      context.header('ETag', etagValue)
      context.header('Cache-Control', 'no-cache, must-revalidate')

      if (matchesIfNoneMatch(context.req.header('If-None-Match'), etagValue)) {
        return context.body(null, 304)
      }

      return context.json(notifications, 200)
    } catch (error) {
      console.error('[Notifications] Fetch error:', error)
      return context.json({ error: 'Failed to fetch notifications' }, 500)
    }
  })
  /**
   * PATCH /notifications/:id/read — mark a single notification as read.
   */
  .patch('/notifications/:id/read', async (context) => {
    try {
      const notificationId = context.req.param('id')
      const found = await context.get('notificationRepository').markRead(notificationId, await notificationScope(context))
      if (!found) return context.json({ error: 'Notification not found' }, 404)
      return context.json({ success: true }, 200)
    } catch (error) {
      console.error('[Notifications] Mark read error:', error)
      return context.json({ error: 'Failed to update notification' }, 500)
    }
  })
  /**
   * PATCH /notifications/:id/unread — mark a single notification as unread.
   */
  .patch('/notifications/:id/unread', async (context) => {
    try {
      const notificationId = context.req.param('id')
      const found = await context.get('notificationRepository').markUnread(notificationId, await notificationScope(context))
      if (!found) return context.json({ error: 'Notification not found' }, 404)
      return context.json({ success: true }, 200)
    } catch (error) {
      console.error('[Notifications] Mark unread error:', error)
      return context.json({ error: 'Failed to update notification' }, 500)
    }
  })
  /**
   * DELETE /notifications/:id — permanently remove a notification.
   */
  .delete('/notifications/:id', async (context) => {
    try {
      const notificationId = context.req.param('id')
      const found = await context.get('notificationRepository').delete(notificationId)
      if (!found) return context.json({ error: 'Notification not found' }, 404)
      return context.json({ success: true }, 200)
    } catch (error) {
      console.error('[Notifications] Delete error:', error)
      return context.json({ error: 'Failed to delete notification' }, 500)
    }
  })
  /**
   * POST /notifications/mark-all-read — mark every notification as read.
   */
  .post('/notifications/mark-all-read', async (context) => {
    try {
      await context.get('notificationRepository').markAllRead()
      return context.json({ success: true }, 200)
    } catch (error) {
      console.error('[Notifications] Mark all read error:', error)
      return context.json({ error: 'Failed to update notifications' }, 500)
    }
  })

export { notificationsApp }
