// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Automations slice — access integration tier. An automation acts without its author, so against real D1
 * nobody may save one that does more than they could do by hand, and one that reads a field hidden after it
 * was saved must not run.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, type Permission } from '@beechcms/core'
import { CANONICAL_USERS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const ROLE_ID = 'role_automation_author'

const ordersSeed = defineSeed({
  slug: 'access_orders',
  label: 'Orders',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
    { id: 'br_02', alias: 'margin', label: 'Margin', type: 'text', policies: { visibility: 'hidden' } },
  ],
})

const logSeed = defineSeed({
  slug: 'access_log',
  label: 'Log',
  displayNameAlias: 'title',
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }],
})

const copyAction = (source: string) => ({ type: 'create_entry', seed_slug: 'access_log', field_map: { title: source } })
const mailAction = (body: string) => ({ type: 'send_mail', to: 'ops@example.com', subject_template: 'Order', body_template: body })

function ruleWith(actions: object[], conditions: object | null = null) {
  return { seed_slug: 'access_orders', name: 'rule', triggers: [{ event: 'create' }], trigger_conditions: conditions, actions }
}

describe('automations slice — access (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [ordersSeed, logSeed],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await harness.db.batch([
      harness.db.prepare('DELETE FROM automations'),
      harness.db.prepare('DELETE FROM user_role_assignments WHERE role_id = ?').bind(ROLE_ID),
      harness.db.prepare('DELETE FROM role_permissions WHERE role_id = ?').bind(ROLE_ID),
      harness.db.prepare('DELETE FROM roles WHERE id = ?').bind(ROLE_ID),
    ])
    admin = await harness.asUser('admin')
  })

  async function authorWith(permissions: Permission[]): Promise<TestClient> {
    await harness.db.batch([
      harness.db.prepare('INSERT INTO roles (id, name) VALUES (?, ?)').bind(ROLE_ID, 'Automation author'),
      ...permissions.map((permission) =>
        harness.db.prepare('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)').bind(ROLE_ID, permission)),
      harness.db
        .prepare("INSERT INTO user_role_assignments (id, user_id, role_id, scope) VALUES ('assign_automation_author', ?, ?, '*')")
        .bind(CANONICAL_USERS.editor.id, ROLE_ID),
    ])
    return harness.asUser('editor')
  }

  async function countRows(table: 'automations' | 'content_access_log'): Promise<number | undefined> {
    return (await harness.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())?.n
  }

  it('answers 403 to a reader and updater of all content without manage_automations', async () => {
    const author = await authorWith(['content:read', 'content:create', 'content:update', 'content:delete'])

    const response = await author.get('/api/automations?seed=access_orders')

    expect(response.status).toBe(403)
  })

  it.each([
    ['create_entry without content:create', ['content:read', 'content:update'], copyAction('title')],
    ['edit_field without content:update', ['content:read', 'content:create'], { type: 'edit_field', field: 'title', value: 'x' }],
    ['a mail quoting the entry without content:read', ['content:update'], mailAction('{{title}}')],
  ] as [string, Permission[], object][])('refuses %s and stores nothing', async (_label, permissions, action) => {
    const author = await authorWith(['manage_automations', ...permissions])

    const response = await author.post('/api/automations', ruleWith([action]))

    expect(response.status).toBe(403)
    expect((await response.json<{ type: string }>()).type).toContain('automation-forbidden')
    expect(await countRows('automations')).toBe(0)
  })

  it.each([
    ['a create_entry source', [copyAction('margin')], null],
    ['a template key', [mailAction('{{this.margin}}')], null],
    ['a lookup key', [mailAction('{{access_orders:where(margin=9):title}}')], null],
    ['a condition', [mailAction('hit')], { kind: 'predicate', left: { kind: 'ref', key: 'this.margin' }, op: 'eq', right: { kind: 'literal', value: '9' } }],
    ['a variable filter', [{ type: 'set_variable', name: 'v', filters: [{ field: 'margin', op: 'contains', value: '9' }] }, mailAction('{{v.count}}')], null],
    ['a field of a variable', [{ type: 'set_variable', name: 'v', filters: [] }, mailAction('{{v.lastone.margin}}')], null],
  ])('refuses a hidden field read through %s without manage_seeds', async (_label, actions, conditions) => {
    const author = await authorWith(['manage_automations', 'content:read', 'content:create', 'content:update'])

    const response = await author.post('/api/automations', ruleWith(actions, conditions))

    expect(response.status).toBe(403)
    expect((await response.json<{ detail: string }>()).detail).toContain('access_orders.margin')
    expect(await countRows('automations')).toBe(0)
  })

  it('refuses to change an automation that reads a hidden field, even when only its name is sent', async () => {
    const created = await admin.post('/api/automations', ruleWith([mailAction('{{margin}}')]))
    const { id } = await created.json<{ id: string }>()
    const author = await authorWith(['manage_automations', 'content:read'])

    const response = await author.put(`/api/automations/${id}`, { name: 'renamed' })

    expect(response.status).toBe(403)
    const row = await harness.db.prepare('SELECT name FROM automations WHERE id = ?').bind(id).first<{ name: string }>()
    expect(row?.name).toBe('rule')
  })

  it('stores an automation whose author holds everything it does', async () => {
    const author = await authorWith(['manage_automations', 'content:read', 'content:create'])

    const response = await author.post('/api/automations', ruleWith([copyAction('title')]))

    expect(response.status).toBe(201)
    expect(await countRows('automations')).toBe(1)
  })

  async function createOrderWithAccess(concealedAccess: 0 | 1): Promise<Response> {
    await admin.post('/api/automations', ruleWith([copyAction('margin')]))
    await harness.db.prepare('UPDATE automations SET concealed_access = ?').bind(concealedAccess).run()
    return admin.post('/api/content/access_orders', { title: 'A', margin: '42' })
  }

  it('skips an automation that reads a hidden field when it was saved without that right', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    const response = await createOrderWithAccess(0)

    expect(response.status).toBe(201)
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith(
      expect.stringContaining('skipped'),
      expect.objectContaining({ fields: ['access_orders.margin'] }),
    ))
    logged.mockRestore()
    expect(await countRows('content_access_log')).toBe(0)
  })

  it('runs an automation that reads a hidden field when it was saved with that right', async () => {
    const response = await createOrderWithAccess(1)

    expect(response.status).toBe(201)
    await vi.waitFor(async () => expect(await countRows('content_access_log')).toBe(1))
  })
})
