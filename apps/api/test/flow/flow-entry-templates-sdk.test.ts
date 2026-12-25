// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Entry templates through the script SDK — flow tier (real createBeechApp, D1TestDatabase, real OAuth token).
 * This is the path an MCP agent takes: `beech_search` names the SDK method, a `beech run` script calls it.
 * Route behaviour (expressions, validation, confidential values) is covered by
 * src/features/content/test/integration/content-entry-template*.integration.test.ts.
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { FixedClock, UUID_V4_PATTERN } from '@beechcms/testing'
import { createBeechApp } from '../../src/factory'
import { createBeechSdk } from '../../../../packages/cli/src/sdk/create-sdk'
import type { BeechSdk, SdkTransport } from '../../../../packages/cli/src/sdk/types'
import { D1TestDatabase } from '../helpers/d1-test-database'
import { seedTestUsers } from '../helpers/seed-fixtures'
import { CLI_SCOPES, issueToken } from '../helpers/oauth-flow'
import { TEST_USERS, TEST_ENV } from '../fixtures'

const SEED = 'bulletins'
const FIXED_NOW_MS = Date.UTC(2026, 2, 29, 12)
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'
const [ADMIN, EDITOR] = TEST_USERS

const CANDIDATE = {
  slug: SEED,
  label: 'Bulletin',
  labelPlural: 'Bulletins',
  displayNameAlias: 'title',
  branches: [
    { alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { alias: 'issue', label: 'Issue', type: 'number' },
  ],
}

describe('entry templates through the script SDK — flow (real D1, OAuth)', () => {
  let db: D1TestDatabase
  let app: ReturnType<typeof createBeechApp>
  let adminJwt: string
  let admin: BeechSdk

  const env = () => ({ ...TEST_ENV, DB: db })

  function transportFor(token: string): SdkTransport {
    return {
      async send({ method, path, body }) {
        return app.request(path, {
          method,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        }, env())
      },
    }
  }

  /** An SDK holding every script scope for `jwt`'s user, so only RBAC can deny a call. */
  async function sdkFor(jwt: string, state: string): Promise<BeechSdk> {
    const { access_token } = await issueToken(app, db, jwt, CLI_SCOPES, state)
    return createBeechSdk({ transport: transportFor(access_token) }).sdk
  }

  async function login(email: string): Promise<string> {
    const res = await app.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'password123' }),
    }, env())
    expect(res.status).toBe(200)
    return (await res.json<{ token: string }>()).token
  }

  /** The editor account, holding exactly `permissions` on the seed and nothing else. */
  async function editorWith(permissions: string[]): Promise<BeechSdk> {
    await db.prepare('INSERT INTO roles (id, name) VALUES (?, ?)').bind('role_tpl', 'Template tester').run()
    for (const permission of permissions) {
      await db.prepare('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)').bind('role_tpl', permission).run()
    }
    await db.prepare('INSERT INTO user_role_assignments (id, user_id, role_id, scope) VALUES (?, ?, ?, ?)')
      .bind('ura_tpl', EDITOR.id, 'role_tpl', SEED).run()
    return sdkFor(await login(EDITOR.email), 'state-editor')
  }

  async function createSeed(): Promise<void> {
    const headers = { Authorization: `Bearer ${adminJwt}`, 'Content-Type': 'application/json' }
    const planned = await app.request(`/api/seeds/${SEED}/mcp-plan`, { method: 'POST', headers, body: JSON.stringify({ candidate: CANDIDATE }) }, env())
    const { expectedVersion } = await planned.json<{ expectedVersion: number }>()
    const applied = await app.request(`/api/seeds/${SEED}/mcp-apply`, {
      method: 'POST', headers, body: JSON.stringify({ candidate: CANDIDATE, expectedVersion, planId: 'seed-init' }),
    }, env())
    expect(applied.status).toBe(200)
  }

  async function createTemplate(name: string, values: Record<string, unknown>): Promise<string> {
    const outcome = await admin.entrytemplates.create(SEED, { name, values })
    if (outcome.kind !== 'executed') throw new Error(`Arrange failed: template create answered ${outcome.kind}`)
    return (outcome.data as { id: string }).id
  }

  async function count(table: 'entry_templates' | 'content_bulletins'): Promise<number> {
    const row = await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>()
    return row?.n ?? -1
  }

  beforeEach(async () => {
    db = new D1TestDatabase()
    await seedTestUsers(db, [ADMIN, { ...EDITOR, grantSuperAdmin: false }])
    app = createBeechApp({ seeds: [], authProviders: { clock: new FixedClock(FIXED_NOW_MS) } })
    adminJwt = await login(ADMIN.email)
    await createSeed()
    admin = await sdkFor(adminJwt, 'state-admin')
  })

  it('create stores a template written with aliases, and list and get read it back', async () => {
    const created = await admin.entrytemplates.create(SEED, { name: 'Weekly', values: { title: 'Digest {{today}}', issue: 7 } })

    expect(created).toMatchObject({ kind: 'executed', status: 201 })
    const { id } = (created as { data: { id: string } }).data
    expect(id).toMatch(UUID_V4_PATTERN)
    expect(await admin.entrytemplates.list(SEED)).toMatchObject([{ id, name: 'Weekly' }])
    expect(await admin.entrytemplates.get(SEED, id)).toMatchObject({ values: { title: 'Digest {{today}}', issue: 7 } })
  })

  it('prefill returns the resolved values and creates no entry', async () => {
    const id = await createTemplate('Weekly', { title: 'Digest {{today}}' })

    const prefill = await admin.entrytemplates.prefill(SEED, id)

    expect(prefill).toMatchObject({ values: { title: 'Digest 2026-03-29' }, issues: [] })
    expect(await count('content_bulletins')).toBe(0)
  })

  it('createEntry creates an entry from the template, with an override replacing one value', async () => {
    const id = await createTemplate('Weekly', { title: 'Digest', issue: 7 })

    const outcome = await admin.entrytemplates.createEntry(SEED, id, { title: 'Special' })

    expect(outcome).toMatchObject({ kind: 'executed', status: 201 })
    const entry = await admin.content.get(SEED, (outcome as { data: { id: string } }).data.id)
    expect(entry.data).toMatchObject({ title: 'Special', issue: 7 })
  })

  it('update renames a template and replaces its values', async () => {
    const id = await createTemplate('Weekly', { title: 'Digest', issue: 7 })

    const outcome = await admin.entrytemplates.update(SEED, id, { name: 'Monthly', values: { title: 'Review' } })

    expect(outcome).toMatchObject({ kind: 'executed', status: 200 })
    expect(await admin.entrytemplates.get(SEED, id)).toMatchObject({ name: 'Monthly', values: { title: 'Review' } })
  })

  it('delete removes the template', async () => {
    const id = await createTemplate('Weekly', { title: 'Digest' })

    const outcome = await admin.entrytemplates.delete(SEED, id)

    expect(outcome).toMatchObject({ kind: 'executed', status: 204 })
    expect(await count('entry_templates')).toBe(0)
  })

  it('createEntry fails when a required field is in neither the template nor the overrides', async () => {
    const id = await createTemplate('No title', { issue: 1 })

    const failure = admin.entrytemplates.createEntry(SEED, id, {})

    await expect(failure).rejects.toMatchObject({ name: 'BeechSdkError', status: 400, body: { errors: expect.arrayContaining([expect.objectContaining({ field: 'title' })]) } })
    expect(await count('content_bulletins')).toBe(0)
  })

  it.each([
    ['without content:create', ['content:read', 'content:update']],
    ['without content:read', ['content:create', 'content:update']],
  ])('a user %s is denied prefill and createEntry, and nothing is created', async (_case, permissions) => {
    const id = await createTemplate('Weekly', { title: 'Digest' })
    const editor = await editorWith(permissions)
    const denial = { name: 'BeechSdkError', status: 403, code: 'forbidden' }

    const failure = editor.entrytemplates.createEntry(SEED, id, {})

    await expect(failure).rejects.toMatchObject(denial)
    await expect(editor.entrytemplates.prefill(SEED, id)).rejects.toMatchObject(denial)
    expect(await count('content_bulletins')).toBe(0)
  })

  it('a user without content:read on the seed is denied list, with the same denial as content.list', async () => {
    const editor = await editorWith(['content:create'])
    const denial = { name: 'BeechSdkError', status: 403, code: 'forbidden' }

    const failure = editor.entrytemplates.list(SEED)

    await expect(failure).rejects.toMatchObject(denial)
    await expect(editor.content.list(SEED)).rejects.toMatchObject(denial)
  })

  it('a user without content:update lists and uses templates but cannot read, change or delete them', async () => {
    const id = await createTemplate('Weekly', { title: 'Digest' })
    const editor = await editorWith(['content:read', 'content:create'])
    const denial = { name: 'BeechSdkError', status: 403, code: 'forbidden' }

    const used = await editor.entrytemplates.createEntry(SEED, id, {})

    expect(used).toMatchObject({ kind: 'executed', status: 201 })
    await expect(editor.entrytemplates.create(SEED, { name: 'Mine', values: {} })).rejects.toMatchObject(denial)
    await expect(editor.entrytemplates.get(SEED, id)).rejects.toMatchObject(denial)
    await expect(editor.entrytemplates.update(SEED, id, { name: 'Mine' })).rejects.toMatchObject(denial)
    await expect(editor.entrytemplates.delete(SEED, id)).rejects.toMatchObject(denial)
    await expect(editor.entrytemplates.delete(SEED, UNKNOWN_ID)).rejects.toMatchObject(denial)
    expect(await db.prepare('SELECT name FROM entry_templates').all()).toMatchObject({ results: [{ name: 'Weekly' }] })
  })
})
