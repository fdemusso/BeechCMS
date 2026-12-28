// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Automations slice — webhook header integration tier. Header values are credentials: against real D1 they
 * must be stored encrypted, never answered, and reach only the URL they were saved for.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { PrivacyService } from '@beechcms/core'
import { createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { D1AutomationRepository } from '../../../../shared/db/repositories/automations.repository.d1'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const PRIVACY_MASTER_KEY = 'test-master-key-32-chars-long!!'
const SECRET = 'Bearer s3cret-token'
const URL = 'https://example.com/hook'

function automationWith(headers: Record<string, string | null>, url = URL) {
  return {
    seed_slug: 'posts',
    name: 'notify',
    triggers: [{ event: 'create' }],
    actions: [{ type: 'webhook', url, headers, body_template: '{}' }],
  }
}

describe('automations slice — webhook headers (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let repository: D1AutomationRepository

  async function startHarness(vars: Record<string, string>): Promise<void> {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      env: vars,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    await harness.db.prepare('DELETE FROM automations').run()
  }

  beforeEach(async () => {
    await startHarness({ PRIVACY_MASTER_KEY })
    repository = new D1AutomationRepository(env.DB, new PrivacyService(PRIVACY_MASTER_KEY))
  })

  async function createAutomation(): Promise<string> {
    const response = await admin.post('/api/automations', automationWith({ Authorization: SECRET }))
    if (response.status !== 201) throw new Error(`automation create returned ${response.status}`)
    return (await response.json<{ id: string }>()).id
  }

  async function storedActions(): Promise<string> {
    const row = await harness.db.prepare('SELECT actions FROM automations').first<{ actions: string }>()
    return row?.actions ?? ''
  }

  /** The headers the runner would send. */
  async function runnableHeaders(): Promise<unknown> {
    const [automation] = await repository.findActive('posts', 'create')
    const [action] = automation.actions
    return action.type === 'webhook' ? action.headers : undefined
  }

  it('stores the value encrypted and hands the runner the clear text', async () => {
    const response = await admin.post('/api/automations', automationWith({ Authorization: SECRET }))

    expect(response.status).toBe(201)
    expect(await storedActions()).not.toContain('s3cret-token')
    expect(await runnableHeaders()).toEqual({ Authorization: SECRET })
  })

  it.each([
    ['the list', () => '/api/automations?seed=posts'],
    ['the single automation', (id: string) => `/api/automations/${id}`],
  ])('answers header names without a value in %s', async (_label, path) => {
    const id = await createAutomation()

    const response = await admin.get(path(id))

    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toContain('"headers":{"Authorization":null}')
    expect(text).not.toContain('sealed')
  })

  it('keeps the stored value when an update sends the header as null for the same URL', async () => {
    const id = await createAutomation()

    const response = await admin.put(`/api/automations/${id}`, automationWith({ Authorization: null, 'X-Env': 'prod' }))

    expect(response.status).toBe(204)
    expect(await runnableHeaders()).toEqual({ Authorization: SECRET, 'X-Env': 'prod' })
  })

  it('answers 400 when an update moves a null header to another URL, and changes nothing', async () => {
    const id = await createAutomation()
    const before = await storedActions()

    const response = await admin.put(`/api/automations/${id}`, automationWith({ Authorization: null }, 'https://example.org/hook'))

    expect(response.status).toBe(400)
    expect((await response.json<{ type: string }>()).type).toContain('webhook-header-value-required')
    expect(await storedActions()).toBe(before)
  })

  it('answers 503 without PRIVACY_MASTER_KEY and stores nothing', async () => {
    await startHarness({})

    const response = await admin.post('/api/automations', automationWith({ Authorization: SECRET }))

    expect(response.status).toBe(503)
    expect((await response.json<{ type: string }>()).type).toContain('privacy-not-configured')
    expect(await storedActions()).toBe('')
  })

  it('seals the values stored in clear text by earlier versions', async () => {
    await harness.db
      .prepare(`INSERT INTO automations (id, seed_slug, name, enabled, triggers, actions, created_at, updated_at)
                VALUES ('legacy', 'posts', 'legacy', 1, '[{"event":"create"}]', ?, 0, 0)`)
      .bind(JSON.stringify(automationWith({ Authorization: SECRET }).actions))
      .run()

    await repository.sealStoredHeaders()

    expect(await storedActions()).not.toContain('s3cret-token')
    expect(await runnableHeaders()).toEqual({ Authorization: SECRET })
  })

  it('seals a clear value the first time the automation is read', async () => {
    await createAutomation()
    await env.DB.prepare('UPDATE automations SET actions = ?')
      .bind(JSON.stringify(automationWith({ Authorization: SECRET }).actions))
      .run()

    expect(await runnableHeaders()).toEqual({ Authorization: SECRET })

    expect(await storedActions()).not.toContain('s3cret-token')
  })
})
