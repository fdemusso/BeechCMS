// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

describe('rbac roles — integration (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // Custom roles outlive each test in the file's D1 storage frame; names are UNIQUE.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    harness = await createTestHarness({
      db: env.DB,
      users: [CANONICAL_USERS.admin],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
  })

  const createRole = async (name: string): Promise<string> => {
    const response = await admin.post('/api/rbac/roles', { name, permissions: ['manage_users'] })
    expect(response.status).toBe(201)
    return (await response.json<{ id: string }>()).id
  }

  const persistedIcon = async (roleId: string): Promise<string | null | undefined> =>
    (await harness.db.prepare('SELECT icon FROM roles WHERE id = ?').bind(roleId).first<{ icon: string | null }>())?.icon

  describe('POST /api/rbac/roles', () => {
    it('lets SuperAdmin create a role carrying manage_layout, persisted in role_permissions', async () => {
      const response = await admin.post('/api/rbac/roles', { name: 'Layout editor', permissions: ['manage_layout'] })

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      const rows = await harness.db
        .prepare('SELECT permission FROM role_permissions WHERE role_id = ?')
        .bind(id)
        .all<{ permission: string }>()
      expect(rows.results).toEqual([{ permission: 'manage_layout' }])
    })

    it('lets SuperAdmin create a role carrying manage_seeds, persisted in role_permissions', async () => {
      const response = await admin.post('/api/rbac/roles', { name: 'Seeds editor', permissions: ['manage_seeds'] })

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      const rows = await harness.db
        .prepare('SELECT permission FROM role_permissions WHERE role_id = ?')
        .bind(id)
        .all<{ permission: string }>()
      expect(rows.results).toEqual([{ permission: 'manage_seeds' }])
    })

    it('saves an unknown icon as sent and answers a warning naming the closest valid icons', async () => {
      const response = await admin.post('/api/rbac/roles', { name: 'Drivers', icon: 'Cars', permissions: ['content:read'] })

      expect(response.status).toBe(201)
      const { id, warnings } = await response.json<{ id: string; warnings?: string[] }>()
      expect(warnings).toHaveLength(1)
      expect(warnings?.[0]).toContain("icon 'Cars' is not a dashboard icon name")
      expect(warnings?.[0]).toContain('Closest: Car')
      expect(await persistedIcon(id)).toBe('Cars')
    })

    it('answers no warnings for a known icon', async () => {
      const response = await admin.post('/api/rbac/roles', { name: 'Drivers', icon: 'Car', permissions: ['content:read'] })

      expect(response.status).toBe(201)
      const body = await response.json<{ id: string }>()
      expect(body).toEqual({ id: body.id })
      expect(await persistedIcon(body.id)).toBe('Car')
    })
  })

  describe('PUT /api/rbac/roles/:roleId', () => {
    it('saves an unknown icon as sent and answers a warning', async () => {
      const roleId = await createRole('Alpha')

      const response = await admin.put(`/api/rbac/roles/${roleId}`, { name: 'Alpha', icon: 'Cars', permissions: ['manage_users'] })

      expect(response.status).toBe(200)
      const body = await response.json<{ id: string; warnings?: string[] }>()
      expect(body.warnings?.[0]).toContain("icon 'Cars' is not a dashboard icon name")
      expect(await persistedIcon(roleId)).toBe('Cars')
    })

    it('refuses a rename onto another role\'s name with 409 role-name-taken', async () => {
      const renamedId = await createRole('Alpha')
      await createRole('Beta')

      const response = await admin.put(`/api/rbac/roles/${renamedId}`, { name: 'Beta', permissions: ['manage_users'] })

      expect(response.status).toBe(409)
      expect(await response.json<{ type: string }>()).toMatchObject({ type: 'https://beechcms.dev/problems/role-name-taken' })

      const persisted = await harness.db.prepare('SELECT name FROM roles WHERE id = ?').bind(renamedId).first<{ name: string }>()
      expect(persisted).toEqual({ name: 'Alpha' })
    })
  })
})
