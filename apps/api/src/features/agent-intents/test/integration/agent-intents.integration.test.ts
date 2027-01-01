// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Agent intents slice — integration tier (real D1, full middleware chain).
 * Covers refusals, not-found, state conflicts, response shapes and replay outcomes. The OAuth consent flow,
 * the session policy and the RBAC re-check on replay are covered by test/flow/flow-agent-intents.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, type TestClient, type TestHarness } from '@beechcms/testing'
import { sha256hex } from '@beechcms/core'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const CLIENT_ID = 'intents-test-client'
/** Intents expire ten minutes after creation (AGENT_INTENT_TTL_SECONDS). */
const TTL_MS = 600_000
const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'

type IntentRow = { status: string; result_status: number | null; result_body: string | null; decided_at: number | null }
type IntentBody = { intent: { id: string; status: string; decidedAt: number | null } }
type ApproveBody = IntentBody & { result: { status: number; body: unknown } }
type ProblemBody = { type: string; title: string; status: number; instance: string }

const ROUTES = [
  ['GET', '/api/agent/session'],
  ['GET', '/api/agent/intents'],
  ['GET', '/api/agent/intents/:id'],
  ['POST', '/api/agent/intents/:id/approve'],
  ['POST', '/api/agent/intents/:id/reject'],
] as const

const INTENT_ROUTES = ROUTES.slice(2)

describe('agent-intents slice — integration (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient
  let tokenCounter = 0

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // These rows outlive each test in the file's D1 storage, and deactivation is a test here.
    await env.DB.prepare('DELETE FROM agent_intents').run()
    await env.DB.prepare('DELETE FROM oauth_tokens').run()
    await env.DB.prepare('DELETE FROM users').run()
    harness = await createTestHarness({
      db: env.DB,
      // A purge writes to the deletion ledger, which needs the simulated R2 binding.
      env: { MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    await env.DB.prepare(
      `INSERT OR IGNORE INTO oauth_clients (client_id, name, redirect_uris, allowed_scopes) VALUES (?, 'Intents test', '[]', 'agent:read')`,
    ).bind(CLIENT_ID).run()
  })

  /** A client holding an OAuth access token of the admin with exactly these scopes, and the consent behind it. */
  async function oauthClient(scope: string, base: TestClient = harness.anonymous()): Promise<TestClient> {
    await env.DB.prepare(
      `INSERT INTO oauth_consents (id, client_id, user_id, scopes) VALUES (?, ?, ?, ?)
       ON CONFLICT(client_id, user_id) DO UPDATE SET scopes = excluded.scopes`,
    ).bind(crypto.randomUUID(), CLIENT_ID, CANONICAL_USERS.admin.id, scope).run()
    const token = String(++tokenCounter).padStart(64, '0')
    await env.DB.prepare(
      `INSERT INTO oauth_tokens (id, token_hash, token_type, client_id, user_id, scope, authorization_code_hash, expires_at)
       VALUES (?, ?, 'access', ?, ?, ?, 'code-hash', ?)`,
    ).bind(`tok-${tokenCounter}`, await sha256hex(token), CLIENT_ID, CANONICAL_USERS.admin.id, scope, harness.clock.nowSeconds() + 3600).run()
    return base.withHeaders({ Authorization: `Bearer ${token}` })
  }

  /** {@link oauthClient} against a production deployment, the only one where publishing waits for approval. */
  const productionAgent = async (scope: string): Promise<TestClient> =>
    oauthClient(scope, await harness.asUser('admin', { env: { ENV: 'production' } }))

  /** A trashed entry: the only kind `?purge=true` erases, so an approved purge can be seen to run. */
  async function createTrashedEntry(): Promise<string> {
    const response = await admin.post('/api/content/posts', { title: 'Keep me', status: 'draft' })
    expect(response.status).toBe(201)
    const { id } = await response.json<{ id: string }>()
    expect((await admin.delete(`/api/content/posts/${id}`)).status).toBe(200)
    return id
  }

  /** A purge through an OAuth token is destructive, so it is stored as an intent in every environment. */
  async function requestPurge(entryId: string): Promise<string> {
    const agent = await oauthClient('content:delete')
    const response = await agent.delete(`/api/content/posts/${entryId}?purge=true`)
    expect(response.status).toBe(202)
    return (await response.json<IntentBody>()).intent.id
  }

  const intentRow = (intentId: string) =>
    env.DB.prepare('SELECT status, result_status, result_body, decided_at FROM agent_intents WHERE id = ?')
      .bind(intentId).first<IntentRow>()

  const entryCount = async (entryId: string): Promise<number | undefined> =>
    (await env.DB.prepare('SELECT COUNT(*) AS n FROM content_posts WHERE id = ?').bind(entryId).first<{ n: number }>())?.n

  const send = (client: TestClient, method: 'GET' | 'POST', path: string, intentId: string) =>
    client.request(path.replace(':id', intentId), { method })

  describe('access', () => {
    it('every route answers 401 to an anonymous caller and leaves the intent pending', async () => {
      const intentId = await requestPurge(await createTrashedEntry())
      const anonymous = harness.anonymous()

      for (const [method, path] of ROUTES) {
        expect((await send(anonymous, method, path, intentId)).status, `${method} ${path}`).toBe(401)
      }

      expect((await intentRow(intentId))?.status).toBe('pending')
    })

    it('every route answers 403 insufficient_scope to an OAuth token without agent scopes', async () => {
      const intentId = await requestPurge(await createTrashedEntry())
      const agent = await oauthClient('content:write content:delete')

      for (const [method, path] of ROUTES) {
        const response = await send(agent, method, path, intentId)
        expect(response.status, `${method} ${path}`).toBe(403)
        expect(await response.json()).toMatchObject({ error: 'insufficient_scope' })
      }

      expect((await intentRow(intentId))?.status).toBe('pending')
    })

    it('a deactivated owner receives 403 account_disabled on approve and nothing runs', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)
      await env.DB.prepare('UPDATE users SET is_active = 0 WHERE id = ?').bind(CANONICAL_USERS.admin.id).run()

      const response = await admin.post(`/api/agent/intents/${intentId}/approve`)

      expect(response.status).toBe(403)
      expect(await response.json()).toMatchObject({ error: 'account_disabled' })
      expect((await intentRow(intentId))?.status).toBe('pending')
      expect(await entryCount(entryId)).toBe(1)
    })

    it('every intent route answers 404 intent_not_found for an id that does not exist', async () => {
      for (const [method, path] of INTENT_ROUTES) {
        const response = await send(admin, method, path, UNKNOWN_ID)

        expect(response.status, `${method} ${path}`).toBe(404)
        expect(response.headers.get('Content-Type')).toContain('application/problem+json')
        expect(await response.json<ProblemBody>()).toMatchObject({
          type: 'https://beechcms.dev/problems/intent_not_found',
          title: 'Not Found',
          status: 404,
          instance: path.replace(':id', UNKNOWN_ID),
        })
      }
    })

    it('another user rejecting an intent receives 404 and the intent stays pending', async () => {
      const intentId = await requestPurge(await createTrashedEntry())
      const viewer = await harness.asUser('viewer')

      const response = await viewer.post(`/api/agent/intents/${intentId}/reject`)

      expect(response.status).toBe(404)
      expect((await intentRow(intentId))?.status).toBe('pending')
    })
  })

  describe('GET /api/agent/session', () => {
    it('identifies the caller by their own user id', async () => {
      const editor = await harness.asUser('editor')

      const response = await editor.get('/api/agent/session')

      expect(response.status).toBe(200)
      expect(await response.json<{ userId: string }>()).toMatchObject({ userId: CANONICAL_USERS.editor.id })
    })
  })

  describe('GET /api/agent/intents', () => {
    it('lists newest first, without the owner, the payload hash or the request body', async () => {
      const older = await requestPurge(UNKNOWN_ID)
      harness.clock.advance(1_000)
      const newer = await requestPurge(UNKNOWN_ID)

      const response = await admin.get('/api/agent/intents')

      expect(response.status).toBe(200)
      const { intents } = await response.json<{ intents: Array<Record<string, unknown>> }>()
      expect(intents.map(intent => intent.id)).toEqual([newer, older])
      expect(Object.keys(intents[0]).sort()).toEqual([
        'clientId', 'createdAt', 'decidedAt', 'expiresAt', 'id', 'method', 'operationId', 'path', 'result', 'risk', 'status', 'summary',
      ])
    })

    it('omits an intent from the second it expires', async () => {
      await requestPurge(UNKNOWN_ID)
      harness.clock.advance(TTL_MS)
      // The dashboard token lives 900 s, so it is still valid after the intent's 600 s.
      const response = await admin.get('/api/agent/intents')

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ intents: [] })
    })

    it('returns at most 50 intents', async () => {
      const agent = await oauthClient('content:delete')
      for (let index = 0; index < 51; index++) {
        expect((await agent.delete(`/api/content/posts/${UNKNOWN_ID}?purge=true`)).status).toBe(202)
      }

      const response = await admin.get('/api/agent/intents')

      expect(response.status).toBe(200)
      expect((await response.json<{ intents: unknown[] }>()).intents).toHaveLength(50)
    })
  })

  describe('GET /api/agent/intents/:id', () => {
    it('the detail of an undecided intent reads as expired from its deadline on', async () => {
      const intentId = await requestPurge(await createTrashedEntry())
      const readStatus = async () => {
        const response = await admin.get(`/api/agent/intents/${intentId}`)
        expect(response.status).toBe(200)
        return (await response.json<IntentBody>()).intent.status
      }
      harness.clock.advance(TTL_MS - 1000)
      expect(await readStatus()).toBe('pending')

      harness.clock.advance(1000)

      expect(await readStatus()).toBe('expired')
    })

    it('returns the stored request body as parsed JSON and never the payload hash', async () => {
      const role = await env.DB.prepare('SELECT id FROM roles LIMIT 1').first<{ id: string }>()
      const request = { email: 'invitee@beech.test', roleId: role?.id, scope: '*' }
      const agent = await oauthClient('users:write')
      const created = await agent.post('/api/rbac/invitations', request)
      expect(created.status).toBe(202)
      const intentId = (await created.json<IntentBody>()).intent.id

      const response = await admin.get(`/api/agent/intents/${intentId}`)

      expect(response.status).toBe(200)
      const { intent } = await response.json<{ intent: Record<string, unknown> }>()
      expect(intent).toMatchObject({ id: intentId, operationId: 'invitations.create', clientId: CLIENT_ID, body: request })
      expect(intent).not.toHaveProperty('bodyHash')
      expect(intent).not.toHaveProperty('userId')
    })
  })

  describe('POST /api/agent/intents/:id/approve', () => {
    it('replays the stored query string and stores the outcome it answers with', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)

      const response = await admin.post(`/api/agent/intents/${intentId}/approve`)

      expect(response.status).toBe(200)
      const body = await response.json<ApproveBody>()
      expect(body.result.status).toBe(200)
      expect(body.intent).toMatchObject({ id: intentId, status: 'executed', decidedAt: harness.clock.nowSeconds() })
      // Without ?purge=true the replay would find no live entry and leave the trashed row in place.
      expect(await entryCount(entryId)).toBe(0)
      const row = await intentRow(intentId)
      expect(row).toMatchObject({ status: 'executed', result_status: 200 })
      expect(JSON.parse(row?.result_body ?? 'null')).toEqual(body.result.body)
    })

    it('records a replay the target route refuses as failed, with its status and body', async () => {
      const intentId = await requestPurge(UNKNOWN_ID)

      const response = await admin.post(`/api/agent/intents/${intentId}/approve`)

      expect(response.status).toBe(200)
      const body = await response.json<ApproveBody>()
      expect(body.result.status).toBe(404)
      expect(body.result.body).not.toBeNull()
      expect(body.intent.status).toBe('failed')
      expect(await intentRow(intentId)).toMatchObject({ status: 'failed', result_status: 404 })
    })

    it.each([
      ['left the catalog', 'removed.operation'],
      ['is excluded from agents', 'auth.logout'],
    ])('answers result 410 and runs nothing when the stored operation %s', async (_label, operationId) => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)
      // No route can produce this: it is an intent stored before a deploy changed the catalog.
      await env.DB.prepare('UPDATE agent_intents SET operation_id = ? WHERE id = ?').bind(operationId, intentId).run()

      const response = await admin.post(`/api/agent/intents/${intentId}/approve`)

      expect(response.status).toBe(200)
      expect((await response.json<ApproveBody>()).result).toEqual({ status: 410, body: null })
      expect(await intentRow(intentId)).toMatchObject({ status: 'failed', result_status: 410, result_body: null })
      expect(await entryCount(entryId)).toBe(1)
    })

    it('refuses with 409 intent_expired at the exact expiry second and runs nothing', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)
      harness.clock.advance(TTL_MS)

      const response = await admin.post(`/api/agent/intents/${intentId}/approve`)

      expect(response.status).toBe(409)
      expect((await response.json<ProblemBody>()).type).toBe('https://beechcms.dev/problems/intent_expired')
      expect(await intentRow(intentId)).toMatchObject({ status: 'expired', decided_at: harness.clock.nowSeconds() })
      expect(await entryCount(entryId)).toBe(1)
    })

    it('refuses a rejected intent with 409 intent_not_pending and runs nothing', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)
      await admin.post(`/api/agent/intents/${intentId}/reject`)

      const response = await admin.post(`/api/agent/intents/${intentId}/approve`)

      expect(response.status).toBe(409)
      expect((await response.json<ProblemBody>()).type).toBe('https://beechcms.dev/problems/intent_not_pending')
      expect((await intentRow(intentId))?.status).toBe('rejected')
      expect(await entryCount(entryId)).toBe(1)
    })
  })

  describe('approving after the content changed', () => {
    type Entry = { status: string; updated_at: number; data: { title: string } }

    async function createEntry(status: 'draft' | 'published' = 'draft'): Promise<string> {
      const response = await admin.post('/api/content/posts', { title: 'Original', status })
      expect(response.status).toBe(201)
      return (await response.json<{ id: string }>()).id
    }

    const readEntry = async (entryId: string): Promise<Entry> => (await admin.get(`/api/content/posts/${entryId}`)).json<Entry>()

    const readDraft = async (entryId: string) =>
      (await admin.get(`/api/content/posts/${entryId}/draft`)).json<{ data: { title: string }; updated_at: number }>()

    async function intentOf(response: Response): Promise<string> {
      expect(response.status).toBe(202)
      return (await response.json<IntentBody>()).intent.id
    }

    async function requestPublish(entryId: string, headers: Record<string, string> = {}): Promise<string> {
      const agent = (await productionAgent('content:write')).withHeaders(headers)
      return intentOf(await agent.put(`/api/content/posts/${entryId}`, { title: 'By the agent', status: 'published' }))
    }

    async function requestDraftPublish(entryId: string): Promise<string> {
      return intentOf(await (await productionAgent('content:write')).post(`/api/content/posts/${entryId}/draft/publish`))
    }

    const approve = (intentId: string) => admin.post(`/api/agent/intents/${intentId}/approve`)

    async function expectConflict(response: Response, intentId: string, problem: string): Promise<void> {
      expect(response.status).toBe(200)
      const { result } = await response.json<{ result: { status: number; body: ProblemBody } }>()
      expect(result.status).toBe(409)
      expect(result.body.type).toBe(`https://beechcms.dev/problems/${problem}`)
      expect(await intentRow(intentId)).toMatchObject({ status: 'failed', result_status: 409 })
    }

    it('runs a dashboard layout reset requested with If-Match', async () => {
      const layout = { version: 1, tabs: [], widgets: [] }
      await harness.db.prepare(
        "INSERT OR REPLACE INTO dashboard_layouts (scope, layout, updated_by, updated_at) VALUES ('default', ?, 'someone', 1700000000)",
      ).bind(JSON.stringify(layout)).run()
      const agent = (await oauthClient('settings:write')).withHeaders({ 'If-Match': '"1700000000"' })
      const intentId = await intentOf(await agent.delete('/api/dashboard-layout'))

      const response = await approve(intentId)

      expect(response.status).toBe(200)
      expect((await response.json<ApproveBody>()).result).toEqual({ status: 200, body: { ok: true } })
      expect((await intentRow(intentId))?.status).toBe('executed')
      const stored = await harness.db.prepare('SELECT COUNT(*) AS n FROM dashboard_layouts').first<{ n: number }>()
      expect(stored?.n).toBe(0)
    })

    it('publishes an entry nobody touched since the request', async () => {
      const entryId = await createEntry()
      const intentId = await requestPublish(entryId)

      const response = await approve(intentId)

      expect((await response.json<ApproveBody>()).result.status).toBe(200)
      expect(await readEntry(entryId)).toMatchObject({ status: 'published', data: { title: 'By the agent' } })
    })

    it('refuses an update whose If-Match is stale and keeps the later edit', async () => {
      const entryId = await createEntry()
      const intentId = await requestPublish(entryId, { 'If-Match': `"${(await readEntry(entryId)).updated_at}"` })
      await admin.put(`/api/content/posts/${entryId}`, { title: 'By a person' })

      const response = await approve(intentId)

      await expectConflict(response, intentId, 'content-update-conflict')
      expect(await readEntry(entryId)).toMatchObject({ status: 'draft', data: { title: 'By a person' } })
    })

    it.each([
      ['carried no version', {}],
      // The handler reads no version from this value: trusting it would leave the write unguarded.
      ['carried If-Match: *', { 'If-Match': '*' }],
    ])('refuses an update that %s when the entry was edited after the request', async (_label, headers) => {
      const entryId = await createEntry()
      const intentId = await requestPublish(entryId, headers)
      await admin.put(`/api/content/posts/${entryId}`, { title: 'By a person' })

      const response = await approve(intentId)

      await expectConflict(response, intentId, 'content-update-conflict')
      expect(await readEntry(entryId)).toMatchObject({ status: 'draft', data: { title: 'By a person' } })
    })

    it('lets only one of an approval and a simultaneous edit of the same version win', async () => {
      const entryId = await createEntry()
      const { updated_at: version } = await readEntry(entryId)
      const intentId = await requestPublish(entryId)
      const editor = admin.withHeaders({ 'If-Match': `"${version}"` })

      const [approval, edit] = await Promise.all([
        approve(intentId),
        editor.put(`/api/content/posts/${entryId}`, { title: 'By a person' }),
      ])

      const outcomes = [(await approval.json<ApproveBody>()).result.status, edit.status]
      expect([...outcomes].sort()).toEqual([200, 409])
      expect((await readEntry(entryId)).data.title).toBe(outcomes[0] === 200 ? 'By the agent' : 'By a person')
    })

    it('refuses to publish a draft saved again after the request and keeps both versions', async () => {
      const entryId = await createEntry('published')
      await admin.put(`/api/content/posts/${entryId}/draft`, { title: 'Draft the agent saw' })
      const intentId = await requestDraftPublish(entryId)
      await admin.put(`/api/content/posts/${entryId}/draft`, { title: 'Draft edited later' })

      const response = await approve(intentId)

      await expectConflict(response, intentId, 'draft-save-conflict')
      expect((await readEntry(entryId)).data.title).toBe('Original')
      expect((await readDraft(entryId)).data.title).toBe('Draft edited later')
    })

    it('refuses to publish an unpublished entry that gained a draft after the request', async () => {
      const entryId = await createEntry()
      const intentId = await requestDraftPublish(entryId)
      await admin.put(`/api/content/posts/${entryId}/draft`, { title: 'Draft started later' })

      const response = await approve(intentId)

      await expectConflict(response, intentId, 'draft-save-conflict')
      expect(await readEntry(entryId)).toMatchObject({ status: 'draft', data: { title: 'Original' } })
      expect((await readDraft(entryId)).data.title).toBe('Draft started later')
    })

    it('refuses to publish an unpublished entry edited after the request', async () => {
      const entryId = await createEntry()
      const intentId = await requestDraftPublish(entryId)
      await admin.put(`/api/content/posts/${entryId}`, { title: 'By a person' })

      const response = await approve(intentId)

      await expectConflict(response, intentId, 'content-update-conflict')
      expect(await readEntry(entryId)).toMatchObject({ status: 'draft', data: { title: 'By a person' } })
    })

    it('refuses to purge an entry restored, edited and trashed again after the request', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)
      await admin.post(`/api/content/posts/${entryId}/restore`)
      await admin.put(`/api/content/posts/${entryId}`, { title: 'Rescued' })
      await admin.delete(`/api/content/posts/${entryId}`)

      const response = await approve(intentId)

      await expectConflict(response, intentId, 'content-update-conflict')
      expect(await entryCount(entryId)).toBe(1)
    })

    it('refuses to purge an entry restored after the request', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)
      await admin.post(`/api/content/posts/${entryId}/restore`)

      const response = await approve(intentId)

      await expectConflict(response, intentId, 'content-update-conflict')
      expect((await readEntry(entryId)).data.title).toBe('Keep me')
    })
  })

  describe('approving after the app was disconnected', () => {
    it('disconnecting the app expires its pending intents, so an approval runs nothing', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)
      expect((await admin.delete(`/oauth/consents/${CLIENT_ID}`)).status).toBe(200)

      const response = await admin.post(`/api/agent/intents/${intentId}/approve`)

      expect(response.status).toBe(409)
      expect((await response.json<ProblemBody>()).type).toBe('https://beechcms.dev/problems/intent_not_pending')
      expect(await intentRow(intentId)).toMatchObject({ status: 'expired', decided_at: harness.clock.nowSeconds() })
      expect(await entryCount(entryId)).toBe(1)
    })

    it('an intent stored while the app was being disconnected cannot be approved either', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)
      // The request passed authentication before the revocation and was stored after it.
      await env.DB.prepare('UPDATE oauth_consents SET revoked_at = 1 WHERE client_id = ?').bind(CLIENT_ID).run()

      const response = await admin.post(`/api/agent/intents/${intentId}/approve`)

      expect(response.status).toBe(409)
      expect((await response.json<ProblemBody>()).type).toBe('https://beechcms.dev/problems/intent_not_pending')
      expect((await intentRow(intentId))?.status).toBe('expired')
      expect(await entryCount(entryId)).toBe(1)
    })

    it('disconnecting one app leaves the pending intents of another app approvable', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)
      await env.DB.prepare("INSERT INTO oauth_consents (id, client_id, user_id, scopes) VALUES ('other', 'beech-mcp', ?, 'agent:read')")
        .bind(CANONICAL_USERS.admin.id).run()
      expect((await admin.delete('/oauth/consents/beech-mcp')).status).toBe(200)

      const response = await admin.post(`/api/agent/intents/${intentId}/approve`)

      expect((await response.json<ApproveBody>()).result.status).toBe(200)
      expect(await entryCount(entryId)).toBe(0)
    })
  })

  describe('POST /api/agent/intents/:id/reject', () => {
    it('returns the rejected intent, runs nothing and logs a revoke', async () => {
      const entryId = await createTrashedEntry()
      const intentId = await requestPurge(entryId)

      const response = await admin.post(`/api/agent/intents/${intentId}/reject`)

      expect(response.status).toBe(200)
      expect((await response.json<IntentBody>()).intent).toMatchObject({
        id: intentId, status: 'rejected', decidedAt: harness.clock.nowSeconds(), result: null,
      })
      expect((await intentRow(intentId))?.status).toBe('rejected')
      expect(await entryCount(entryId)).toBe(1)
      const { results } = await env.DB
        .prepare("SELECT action FROM activity_logs WHERE entity_type = 'intent' AND entity_id = ? AND action = 'revoke'")
        .bind(intentId).all()
      expect(results).toHaveLength(1)
    })

    it('refuses an executed intent with 409 intent_not_pending and keeps it executed', async () => {
      const intentId = await requestPurge(await createTrashedEntry())
      await admin.post(`/api/agent/intents/${intentId}/approve`)

      const response = await admin.post(`/api/agent/intents/${intentId}/reject`)

      expect(response.status).toBe(409)
      expect((await response.json<ProblemBody>()).type).toBe('https://beechcms.dev/problems/intent_not_pending')
      expect((await intentRow(intentId))?.status).toBe('executed')
    })

    it('refuses an expired intent with 409 intent_expired and marks it expired', async () => {
      const intentId = await requestPurge(UNKNOWN_ID)
      harness.clock.advance(TTL_MS)

      const response = await admin.post(`/api/agent/intents/${intentId}/reject`)

      expect(response.status).toBe(409)
      expect((await response.json<ProblemBody>()).type).toBe('https://beechcms.dev/problems/intent_expired')
      expect((await intentRow(intentId))?.status).toBe('expired')
    })
  })
})
