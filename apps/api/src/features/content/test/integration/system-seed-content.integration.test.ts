// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — system Seeds, integration tier.
 * Entries of a system Seed belong to the feature that owns it, so no content route serves them, whatever the role.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, grantCustomRole, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

describe('content slice — system Seeds (real D1)', () => {
  let harness: TestHarness
  let editor: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    harness = await createTestHarness({
      db: env.DB,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    editor = await harness.asUser('editor')
  })

  it.each([
    ['GET', '/api/content/import_jobs'],
    ['POST', '/api/content/import_jobs'],
    ['PUT', '/api/content/import_jobs/some-id'],
    ['PATCH', '/api/content/import_jobs/bulk'],
    ['DELETE', '/api/content/import_jobs/some-id'],
  ])('answers 404 to %s %s', async (method, path) => {
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['content:read', 'content:create', 'content:update', 'content:delete'], '*')

    const response = await editor.request(path, {
      method,
      ...(method === 'GET' || method === 'DELETE' ? {} : { headers: { 'Content-Type': 'application/json' }, body: '{}' }),
    })

    expect(response.status).toBe(404)
    expect((await response.json<{ type: string }>()).type).toContain('content-seed-not-found')
  })

  it('refuses an automation on a system Seed', async () => {
    const admin = await harness.asUser('admin')

    const response = await admin.post('/api/automations', {
      seed_slug: 'import_jobs',
      name: 'On a system Seed',
      triggers: [{ event: 'create' }],
      actions: [{ type: 'edit_field', field: 'format', value: 'csv' }],
    })

    expect(response.status).toBe(403)
  })
})
