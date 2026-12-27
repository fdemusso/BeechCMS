// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Notifications slice — visibility integration tier. A notification quotes the entry it is about, so against
 * real D1 a caller must see and change only those about content types they may read.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { CANONICAL_USERS, createTestHarness, TEST_SECRET_KEY, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const ROLE_ID = 'role_notice_reader'

const newsSeed = defineSeed({
  slug: 'notice_news',
  label: 'News',
  displayNameAlias: 'title',
  allowPublicPost: true,
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text', policies: { public: true } }],
})

const patientSeed = defineSeed({
  slug: 'notice_patients',
  label: 'Patients',
  displayNameAlias: 'name',
  allowPublicPost: true,
  branches: [{ id: 'br_01', alias: 'name', label: 'Name', type: 'text', policies: { public: true, visibility: 'hidden' } }],
})

interface NotificationBody {
  id: string
  title: string
  message: string
}

describe('notifications slice — visibility (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let newsReader: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [newsSeed, patientSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.batch([
      harness.db.prepare('DELETE FROM notifications'),
      harness.db.prepare('DELETE FROM user_role_assignments WHERE role_id = ?').bind(ROLE_ID),
      harness.db.prepare('DELETE FROM role_permissions WHERE role_id = ?').bind(ROLE_ID),
      harness.db.prepare('DELETE FROM roles WHERE id = ?').bind(ROLE_ID),
      harness.db.prepare('INSERT INTO roles (id, name) VALUES (?, ?)').bind(ROLE_ID, 'Notice reader'),
      harness.db.prepare("INSERT INTO role_permissions (role_id, permission) VALUES (?, 'content:read')").bind(ROLE_ID),
      harness.db
        .prepare('INSERT INTO user_role_assignments (id, user_id, role_id, scope) VALUES (?, ?, ?, ?)')
        .bind('assign_notice_reader', CANONICAL_USERS.editor.id, ROLE_ID, 'notice_news'),
    ])
    admin = await harness.asUser('admin')
    newsReader = await harness.asUser('editor')
  })

  async function insertNotification(id: string, seedSlug: string | null): Promise<void> {
    await harness.db
      .prepare('INSERT INTO notifications (id, title, message, seed_slug) VALUES (?, ?, ?, ?)')
      .bind(id, `title-${id}`, `message-${id}`, seedSlug)
      .run()
  }

  it('lists only the notifications of readable content types for a scoped reader', async () => {
    await insertNotification('news', 'notice_news')
    await insertNotification('patient', 'notice_patients')
    await insertNotification('untied', null)

    const response = await newsReader.get('/api/content/notifications')

    expect(response.status).toBe(200)
    const body = await response.json<NotificationBody[]>()
    expect(body.map((item) => item.id)).toEqual(['news'])
  })

  it('lists every notification for a reader of all content', async () => {
    await insertNotification('news', 'notice_news')
    await insertNotification('untied', null)

    const response = await admin.get('/api/content/notifications')

    expect(response.status).toBe(200)
    const body = await response.json<NotificationBody[]>()
    expect(body.map((item) => item.id).sort()).toEqual(['news', 'untied'])
  })

  it.each(['read', 'unread'])('answers 404 to %s on a notification outside the scope and changes nothing', async (action) => {
    const isRead = action === 'read' ? 0 : 1
    await insertNotification('patient', 'notice_patients')
    await harness.db.prepare('UPDATE notifications SET is_read = ?').bind(isRead).run()

    const response = await newsReader.patch(`/api/content/notifications/patient/${action}`)

    expect(response.status).toBe(404)
    const row = await harness.db.prepare('SELECT is_read FROM notifications').first<{ is_read: number }>()
    expect(row?.is_read).toBe(isRead)
  })

  it('ties the notification of a public submission to its content type and quotes no hidden value', async () => {
    const trusted = harness.anonymous().withHeaders({ 'X-API-Key': TEST_SECRET_KEY })

    const response = await trusted.post('/api/v1/public/notice_patients/add', { data: { name: 'Mario Rossi' } })

    expect(response.status).toBe(201)
    const { slug } = await response.json<{ slug: string }>()
    expect(slug).not.toContain('mario')
    const inbox = await (await admin.get('/api/content/notifications')).json<NotificationBody[]>()
    expect(inbox).toHaveLength(1)
    expect(inbox[0].message).not.toContain('Mario')
    const row = await harness.db.prepare('SELECT seed_slug FROM notifications').first<{ seed_slug: string }>()
    expect(row?.seed_slug).toBe('notice_patients')
    const activity = await harness.db.prepare("SELECT details FROM activity_logs WHERE action = 'create' AND entity_slug = ?").bind(slug).first<{ details: string }>()
    expect(activity?.details).not.toContain('Mario')
  })
})
