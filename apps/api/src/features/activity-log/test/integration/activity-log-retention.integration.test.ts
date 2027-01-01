// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Activity log slice — retention integration tier. Covers the two retention settings through `/api/settings`
 * and the hourly prune against real D1. The cron has no HTTP surface, so the act of the prune cases is the
 * `pruneActivityLog` call itself.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { D1ActivityLogRepository } from '../../../../shared/db/repositories/d1-activity-log.repository'
import { D1SiteSettingsRepository } from '../../../../shared/db/repositories/site-settings.repository.d1'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import { pruneActivityLog } from '../../jobs/activity-log-prune'

const SECONDS_PER_DAY = 86_400

interface RetentionBody {
  activityRetentionDays: number
  securityActivityRetentionDays: number
}

describe('activity log slice — retention (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    // Neither table is reset by the harness.
    await harness.db.prepare('DELETE FROM site_settings').run()
    await harness.db.prepare('DELETE FROM activity_logs').run()
  })

  async function logEntry(id: string, entityType: string, ageInDays: number): Promise<void> {
    await harness.db
      .prepare(
        `INSERT INTO activity_logs (id, user_id, user_email, action, entity_type, entity_id, created_at)
         VALUES (?, 'u', 'u@example.com', 'update', ?, ?, ?)`,
      )
      .bind(id, entityType, id, harness.clock.nowSeconds() - ageInDays * SECONDS_PER_DAY)
      .run()
  }

  async function remainingIds(): Promise<string[]> {
    const { results } = await harness.db.prepare('SELECT id FROM activity_logs ORDER BY id').all<{ id: string }>()
    return results.map((row) => row.id)
  }

  function runPrune() {
    return pruneActivityLog({
      activityLogRepository: new D1ActivityLogRepository(env.DB),
      siteSettingsRepository: new D1SiteSettingsRepository(env.DB),
      clock: harness.clock,
    })
  }

  describe('GET and PUT /api/settings', () => {
    it('reports both periods as 0 when they were never configured', async () => {
      const response = await admin.get('/api/settings')

      expect(response.status).toBe(200)
      expect(await response.json<RetentionBody>()).toMatchObject({ activityRetentionDays: 0, securityActivityRetentionDays: 0 })
    })

    it('stores each period on its own', async () => {
      const saved = await admin.put('/api/settings', { activityRetentionDays: 90, securityActivityRetentionDays: 365 })

      expect(saved.status).toBe(200)
      const stored = await admin.get('/api/settings')
      expect(await stored.json<RetentionBody>()).toMatchObject({ activityRetentionDays: 90, securityActivityRetentionDays: 365 })
    })

    it('refuses a period under 30 days and stores nothing', async () => {
      const response = await admin.put('/api/settings', { securityActivityRetentionDays: 7 })

      expect(response.status).toBe(400)
      expect((await response.json<{ type: string }>()).type).toBe('settings-invalid-activity-retention')
      const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM site_settings').first<{ n: number }>()
      expect(row?.n).toBe(0)
    })
  })

  describe('pruneActivityLog', () => {
    it('deletes nothing while no period is configured', async () => {
      await logEntry('content-old', 'content', 4000)
      await logEntry('auth-old', 'auth', 4000)

      const deleted = await runPrune()

      expect(deleted).toBe(0)
      expect(await remainingIds()).toEqual(['auth-old', 'content-old'])
    })

    it('deletes routine entries past their period and keeps the ones inside it, security ones included', async () => {
      await admin.put('/api/settings', { activityRetentionDays: 30 })
      await logEntry('content-past', 'content', 31)
      await logEntry('content-edge', 'content', 30)
      await logEntry('seed-past', 'seed', 400)
      await logEntry('auth-old', 'auth', 400)
      await logEntry('role-old', 'role', 400)

      await runPrune()

      // The settings save logs an entry of its own, dated now.
      const remaining = await harness.db
        .prepare(`SELECT id FROM activity_logs WHERE entity_type != 'settings' ORDER BY id`)
        .all<{ id: string }>()
      expect(remaining.results.map((row) => row.id)).toEqual(['auth-old', 'content-edge', 'role-old'])
    })

    it('deletes security entries past their own period and keeps the routine ones', async () => {
      await new D1SiteSettingsRepository(env.DB).setMany({ securityActivityRetentionDays: 90 })
      await logEntry('content-old', 'content', 400)
      await logEntry('auth-past', 'auth', 91)
      await logEntry('session-past', 'session', 91)
      await logEntry('user-recent', 'user', 89)

      const deleted = await runPrune()

      expect(deleted).toBe(2)
      expect(await remainingIds()).toEqual(['content-old', 'user-recent'])
    })
  })
})
