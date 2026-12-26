// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect, afterEach } from 'vitest'
import { FixedClock, UUID_V4_PATTERN, CANONICAL_USERS, provisionSeeds } from '@beechcms/testing'
import { createBeechApp } from '../../src/factory'
import { JoseTokenService } from '../../src/auth/providers/jwt-token.service'
import { D1TestDatabase } from '../helpers/d1-test-database'
import { TEST_ENV, TEST_SEEDS } from '../fixtures'

// Plain paths: `new URL()` resolves to the Workers URL type, which node:fs does not accept.
const testDir = dirname(fileURLToPath(import.meta.url))
const migrationsDir = join(testDir, '../../migrations')
const files = readdirSync(migrationsDir).filter(file => /^\d{4}_.+\.sql$/.test(file)).sort()
const readMigration = (file: string) => readFileSync(join(migrationsDir, file), 'utf8')
const TEST_USERS = [CANONICAL_USERS.admin, CANONICAL_USERS.editor]
const clock = new FixedClock(1700000000000)

describe('Flow: RBAC upgrade from legacy accounts', () => {
  const databases: D1TestDatabase[] = []
  afterEach(() => databases.splice(0).forEach(db => db.close()))

  async function legacyDatabase() {
    const db = new D1TestDatabase({ applyMigrations: false })
    databases.push(db)
    await db.exec(readFileSync(join(testDir, '../fixtures/legacy-migrations/0000_v040_base.sql'), 'utf8'))
    await db.exec(readMigration('0030_test_seeds.sql'))
    await provisionSeeds(db, TEST_SEEDS, clock.nowSeconds())
    for (const [index, user] of TEST_USERS.entries()) {
      await db.prepare('INSERT INTO users (id, email, password_hash, role, name, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(user.id, user.email, user.passwordHash, index === 0 ? 'admin' : 'editor', user.name, clock.nowSeconds()).run()
    }
    return db
  }

  it.each([
    { index: 0, role: 'admin' as const, expectedRole: 'SuperAdmin', rbacStatus: 200, rbacBody: { roles: expect.arrayContaining([expect.objectContaining({ name: 'SuperAdmin' })]) } },
    { index: 1, role: 'editor' as const, expectedRole: 'LegacyEditor', rbacStatus: 403, rbacBody: { error: 'forbidden' } },
  ])('preserves $role content access after applying pending migrations', async ({ index, role, expectedRole, rbacStatus, rbacBody }) => {
    const db = await legacyDatabase()
    const app = createBeechApp({ seeds: TEST_SEEDS, authProviders: { clock } })
    const user = TEST_USERS[index]
    const token = await new JoseTokenService(TEST_ENV.JWT_SECRET, {}, clock).issue({ sub: user.id, email: user.email })

    // Fresh fixtures conceal missing backfills.
    for (const file of files.filter(file => file > '0030_test_seeds.sql')) await db.exec(readMigration(file))

    const userColumns = await db.prepare('PRAGMA table_info(users)').all<{ name: string }>()
    expect(userColumns.results.map(column => column.name)).not.toContain('role')
    const contentResponse = await app.request('/api/content/posts', { headers: { Authorization: `Bearer ${token}` } }, { ...TEST_ENV, DB: db })
    expect(contentResponse.status).toBe(200)
    expect(await contentResponse.json<Record<string, unknown>[]>()).toEqual([])
    const rbacResponse = await app.request('/api/rbac/roles', { headers: { Authorization: `Bearer ${token}` } }, { ...TEST_ENV, DB: db })
    expect(rbacResponse.status).toBe(rbacStatus)
    expect(await rbacResponse.json<{ roles?: { name: string }[]; error?: string }>()).toMatchObject(rbacBody)

    const assignments = await db.prepare(`SELECT a.id, a.scope, r.name FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE a.user_id = ?`).bind(user.id).all<{ id: string; scope: string; name: string }>()
    expect(assignments.results).toHaveLength(1)
    expect(assignments.results[0]).toMatchObject({ scope: '*', name: expectedRole })
    expect(assignments.results[0].id).toMatch(UUID_V4_PATTERN)
    const permissions = await db.prepare(`SELECT p.permission FROM role_permissions p JOIN roles r ON r.id = p.role_id WHERE r.name = ? ORDER BY p.permission`).bind(expectedRole).all<{ permission: string }>()
    expect(permissions.results.map(row => row.permission)).toEqual(role === 'admin'
      ? ['content:create', 'content:delete', 'content:read', 'content:update', 'manage_automations', 'manage_layout', 'manage_roles', 'manage_seeds', 'manage_users', 'media:delete', 'media:delete_any', 'media:organize', 'media:read', 'media:upload', 'view_analytics']
      : ['content:create', 'content:delete', 'content:read', 'content:update', 'manage_automations', 'media:delete', 'media:organize', 'media:read', 'media:upload'])
  })

  it('preserves scoped assignments and excludes post-RBAC accounts when replayed', async () => {
    const db = await legacyDatabase()
    for (const file of files.filter(file => file > '0030_test_seeds.sql' && file < '0035')) await db.exec(readMigration(file))
    const assignmentId = '512e0000-0000-4000-8000-000000000002'
    await db.prepare(`INSERT INTO user_role_assignments (id, user_id, role_id, scope)
      SELECT ?, ?, id, 'posts' FROM roles WHERE name = 'SuperAdmin'`).bind(assignmentId, TEST_USERS[1].id).run()
    const newUserId = '512e0000-0000-4000-8000-000000000003'
    await db.prepare(`INSERT INTO users (id, email, password_hash, role, created_at)
      SELECT ?, 'new@example.test', ?, 'editor', created_at + 1 FROM roles WHERE name = 'SuperAdmin'`)
      .bind(newUserId, TEST_USERS[1].passwordHash).run()
    const migration = readMigration('0035_backfill_legacy_role_assignments.sql')

    await db.exec(migration)
    await db.exec(migration)

    const assignments = await db.prepare('SELECT id, user_id, scope FROM user_role_assignments ORDER BY user_id').all<{ id: string; user_id: string; scope: string }>()
    expect(assignments.results).toHaveLength(2)
    expect(assignments.results).toEqual(expect.arrayContaining([
      expect.objectContaining({ user_id: TEST_USERS[0].id, scope: '*' }),
      { id: assignmentId, user_id: TEST_USERS[1].id, scope: 'posts' },
    ]))
    expect(await db.prepare('SELECT count(*) AS count FROM user_role_assignments WHERE user_id = ?').bind(newUserId).first<{ count: number }>()).toEqual({ count: 0 })
    expect(await db.prepare("SELECT count(*) AS count FROM roles WHERE name = 'LegacyEditor'").first<{ count: number }>()).toEqual({ count: 0 })
  })

  it('the media migration gives each role the media permission matching what it holds, and is idempotent', async () => {
    const db = new D1TestDatabase({ applyMigrations: false })
    databases.push(db)
    const migrationFile = '0055_media_permissions.sql'
    for (const file of files.filter(file => file < migrationFile)) await db.exec(readMigration(file))
    const customRoles = [
      { id: 'media-mig-reader', name: 'Reader only', permissions: ['content:read'] },
      { id: 'media-mig-writer', name: 'Writer deleter', permissions: ['content:create', 'content:delete'] },
      { id: 'media-mig-admin', name: 'User admin', permissions: ['manage_users'] },
    ]
    for (const role of customRoles) {
      await db.prepare('INSERT INTO roles (id, name) VALUES (?, ?)').bind(role.id, role.name).run()
      for (const permission of role.permissions) {
        await db.prepare('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)').bind(role.id, permission).run()
      }
    }

    await db.exec(readMigration(migrationFile))
    await db.exec(readMigration(migrationFile))

    const permissionsOf = async (roleId: string) => {
      const rows = await db.prepare('SELECT permission FROM role_permissions WHERE role_id = ? ORDER BY permission').bind(roleId).all<{ permission: string }>()
      return rows.results.map(row => row.permission)
    }
    expect(await permissionsOf('media-mig-reader')).toEqual(['content:read', 'media:read'])
    expect(await permissionsOf('media-mig-writer')).toEqual(['content:create', 'content:delete', 'media:delete', 'media:upload'])
    expect(await permissionsOf('media-mig-admin')).toEqual(['manage_users', 'media:delete_any'])
  })

  it('leaves a fresh database without assignments or a legacy editor role', async () => {
    const db = new D1TestDatabase({ applyMigrations: false })
    databases.push(db)

    for (const file of files) await db.exec(readMigration(file))

    expect(await db.prepare('SELECT count(*) AS count FROM user_role_assignments').first<{ count: number }>()).toEqual({ count: 0 })
    expect(await db.prepare("SELECT count(*) AS count FROM roles WHERE name = 'LegacyEditor'").first<{ count: number }>()).toEqual({ count: 0 })
  })

  it('a fresh database built from every migration has no users.role column', async () => {
    const db = new D1TestDatabase({ applyMigrations: false })
    databases.push(db)

    for (const file of files) await db.exec(readMigration(file))

    const userColumns = await db.prepare('PRAGMA table_info(users)').all<{ name: string }>()
    expect(userColumns.results.map(column => column.name)).not.toContain('role')
  })
})
