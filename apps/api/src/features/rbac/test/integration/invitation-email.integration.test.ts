// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, CollectingExecutionContext, createTestHarness } from '@beechcms/testing'
import { GLOBAL_SCOPE, SUPER_ADMIN_ROLE_NAME } from '@beechcms/core'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

describe('invitation email — integration (real D1)', () => {
  // Resend is the one outside service: its endpoint is stubbed, the provider code is not.
  const resend = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}'))

  beforeEach(async () => {
    __resetSeedRegistryCache()
    resend.mockClear()
    vi.stubGlobal('fetch', resend)
    await env.DB.prepare('DELETE FROM invitations').run()
    await env.DB.prepare('DELETE FROM users').run()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function adminWith(mailEnv: Record<string, string>) {
    const harness = await createTestHarness({
      db: env.DB,
      env: mailEnv,
      users: [CANONICAL_USERS.admin],
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    const role = await env.DB.prepare('SELECT id FROM roles WHERE name = ?').bind(SUPER_ADMIN_ROLE_NAME).first<{ id: string }>()
    const executionCtx = new CollectingExecutionContext()
    const admin = (await harness.asUser('admin')).withExecutionContext(executionCtx)
    const invitation = { email: 'newcomer@beech.test', roleId: role?.id, scope: GLOBAL_SCOPE }
    return { harness, admin, executionCtx, invitation }
  }

  it('with only EMAIL_API_KEY, emails the invitation with that key and says it was queued', async () => {
    const { admin, executionCtx, invitation } = await adminWith({ EMAIL_API_KEY: 'email-key' })

    const response = await admin.post('/api/rbac/invitations', invitation)
    await executionCtx.settle()

    expect(response.status).toBe(201)
    expect(await response.json<{ emailQueued: boolean }>()).toMatchObject({ emailQueued: true })
    expect(resend).toHaveBeenCalledTimes(1)
    expect(new Headers(resend.mock.calls[0][1].headers).get('Authorization')).toBe('Bearer email-key')
  })

  it('without an email provider, creates and regenerates the invitation and says that no email was queued', async () => {
    const { admin, executionCtx, invitation } = await adminWith({})

    const created = await admin.post('/api/rbac/invitations', invitation)
    const { id, ...createdBody } = await created.json<{ id: string; emailQueued: boolean }>()
    const regenerated = await admin.post(`/api/rbac/invitations/${id}/regenerate`)
    await executionCtx.settle()

    expect(created.status).toBe(201)
    expect(createdBody).toMatchObject({ emailQueued: false, inviteUrl: expect.stringContaining('token=') })
    expect(regenerated.status).toBe(200)
    expect(await regenerated.json<{ emailQueued: boolean }>()).toMatchObject({ emailQueued: false })
    expect(resend).not.toHaveBeenCalled()
  })

  it('with only EMAIL_API_KEY, offers the password reset', async () => {
    const { harness } = await adminWith({ EMAIL_API_KEY: 'email-key' })

    const response = await harness.anonymous().get('/auth/features')

    expect(response.status).toBe(200)
    expect(await response.json<{ passwordReset: boolean }>()).toEqual({ passwordReset: true })
  })
})
