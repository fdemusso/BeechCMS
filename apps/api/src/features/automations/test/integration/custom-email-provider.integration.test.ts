// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * `BeechConfig.emailProvider` — integration tier (real D1). Covers the emails of a project that brings its own service,
 * from a request, from an automation and from the cron handler, and what the API reports about it. The choice between
 * the built-in services is covered in mail-transport.test.ts.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createExecutionContext, createScheduledController, env, waitOnExecutionContext } from 'cloudflare:test'
import { defineSeed, type Branch, type EmailProvider, type OutboundEmail } from '@beechcms/core'
import { CANONICAL_USERS, CollectingExecutionContext, createTestHarness, type TestHarness } from '@beechcms/testing'
import { createBeechApp, createBeechWorker, type EmailProviderFactory } from '../../../../package'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'
import type { Env } from '../../../../types'

const ordersSeed = defineSeed({
  slug: 'cep_orders',
  label: 'cep_orders',
  labelPlural: 'cep_orders',
  displayNameAlias: 'title',
  branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true } as Branch],
})

const SENDER = 'Site <noreply@example.com>'
const TICK = new Date('2026-05-14T09:01:00Z')

describe('a project with its own email service (real D1)', () => {
  // Resend's key is set in every test: nothing may reach Resend all the same.
  const resend = vi.fn(async () => new Response('{}'))
  const mailEnv = { RESEND_API_KEY: 'resend-key', EMAIL_FROM: SENDER }
  let sent: OutboundEmail[]
  let service: EmailProvider
  let harness: TestHarness
  let executionCtx: CollectingExecutionContext

  beforeEach(() => {
    sent = []
    service = { send: async (email) => { sent.push(email) } }
    resend.mockClear()
    vi.stubGlobal('fetch', resend)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function startSite(emailProvider: EmailProviderFactory): Promise<void> {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [ordersSeed],
      env: mailEnv,
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders, emailProvider }),
    })
    // The automations of one test would also fire in the next.
    await harness.db.prepare('DELETE FROM automations').run()
    executionCtx = new CollectingExecutionContext()
  }

  async function storeMailAutomation(trigger: Record<string, string>): Promise<void> {
    const admin = await harness.asUser('admin')
    const stored = await admin.post('/api/automations', {
      seed_slug: 'cep_orders',
      name: 'notify',
      triggers: [trigger],
      actions: [{ type: 'send_mail', to: 'ops@example.com', subject_template: 'Order', body_template: '<p>{{title}}</p>' }],
    })
    expect(stored.status).toBe(201)
  }

  it('sends the password reset link through it', async () => {
    await startSite(() => service)

    const response = await harness.anonymous().withExecutionContext(executionCtx)
      .post('/auth/forgot-password', { email: CANONICAL_USERS.editor.email })

    expect(response.status).toBe(200)
    await executionCtx.settle()
    expect(sent).toEqual([expect.objectContaining({ from: SENDER, to: [CANONICAL_USERS.editor.email] })])
    expect(resend).not.toHaveBeenCalled()
  })

  it('sends the email of an automation started by a write through it', async () => {
    await startSite(() => service)
    await storeMailAutomation({ event: 'create' })
    const admin = (await harness.asUser('admin')).withExecutionContext(executionCtx)

    const response = await admin.post('/api/content/cep_orders', { title: 'Lamp', slug: 'lamp', status: 'published' })

    expect(response.status).toBe(201)
    await executionCtx.settle()
    expect(sent).toEqual([expect.objectContaining({ to: ['ops@example.com'], subject: 'Order' })])
    expect(resend).not.toHaveBeenCalled()
  })

  it('sends the email of a scheduled automation through it', async () => {
    await startSite(() => service)
    await storeMailAutomation({ event: 'cron', cron: '* * * * *' })
    const admin = await harness.asUser('admin')
    await admin.post('/api/content/cep_orders', { title: 'Lamp', slug: 'lamp', status: 'published' })
    const context = createExecutionContext()

    await createBeechWorker({ seeds: [], emailProvider: () => service })
      .scheduled(createScheduledController({ scheduledTime: TICK, cron: '* * * * *' }), { ...env, ...mailEnv } as unknown as Env, context)

    await waitOnExecutionContext(context)
    expect(sent).toEqual([expect.objectContaining({ to: ['ops@example.com'], subject: 'Order' })])
    expect(resend).not.toHaveBeenCalled()
  })

  it.each([
    ['ready', true],
    ['unable to send', false],
  ])('when it is %s, the account page is told email is %s', async (_label, ready) => {
    await startSite(() => (ready ? service : null))
    const editor = await harness.asUser('editor')

    const response = await editor.get('/api/settings')

    expect(response.status).toBe(200)
    expect(await response.json<{ features: unknown }>()).toMatchObject({ features: { email: ready } })
  })
})
