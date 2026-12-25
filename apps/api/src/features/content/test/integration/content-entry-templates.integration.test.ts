// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. Entry templates: the five management routes and the two use routes
 * (`prefill`, create-from-template) against real D1 through the full middleware chain.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed, type Branch } from '@beechcms/core'
import { CANONICAL_SEEDS, CANONICAL_USERS, createTestHarness, UUID_V4_PATTERN, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const MASTER_KEY = 'test-master-key-32-chars-minimum-1234567890'
const EDITOR_ROLE_ID = 'role_et_editor'
const EDITOR_ASSIGNMENT_ID = 'ura_et_editor'

const contactsSeed = defineSeed({
  slug: 'et_contacts',
  label: 'et_contacts',
  labelPlural: 'et_contacts',
  displayNameAlias: 'name',
  branches: [
    { id: 'br_01', alias: 'name', label: 'Name', type: 'text', requiredOnCreate: true } as Branch,
    { id: 'br_02', alias: 'email', label: 'Email', type: 'text', policies: { classification: 'confidential' } } as Branch,
    { id: 'br_03', alias: 'pin', label: 'Pin', type: 'text', policies: { privacy: 'hash' } } as Branch,
  ],
})

interface TemplateBody {
  id: string
  seedSlug: string
  name: string
  values: Record<string, unknown>
  concealed: string[]
  updatedBy: string
}
interface ProblemBody { type: string }
interface TemplateRow { name: string; field_values: string; updated_by: string }

describe('content slice — entry templates (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    harness = await createTestHarness({
      db: env.DB,
      seeds: [...CANONICAL_SEEDS, contactsSeed],
      env: {
        MEDIA_BUCKET: (env as unknown as Record<string, unknown>).MEDIA_BUCKET,
        PRIVACY_MASTER_KEY: MASTER_KEY,
      },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    // D1 persists for the file: a previous test's custom role must not leak into this one.
    await harness.db.batch([
      harness.db.prepare('DELETE FROM user_role_assignments WHERE id = ?').bind(EDITOR_ASSIGNMENT_ID),
      harness.db.prepare('DELETE FROM role_permissions WHERE role_id = ?').bind(EDITOR_ROLE_ID),
      harness.db.prepare('DELETE FROM roles WHERE id = ?').bind(EDITOR_ROLE_ID),
    ])
    admin = await harness.asUser('admin')
  })

  /** Gives the canonical editor exactly `permissions` on `slug`, and nothing else. */
  async function assignEditor(slug: string, permissions: string[]): Promise<TestClient> {
    await harness.db.batch([
      harness.db.prepare('INSERT INTO roles (id, name) VALUES (?, ?)').bind(EDITOR_ROLE_ID, 'Entry template editor'),
      ...permissions.map((permission) =>
        harness.db.prepare('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)').bind(EDITOR_ROLE_ID, permission)),
      harness.db
        .prepare('INSERT INTO user_role_assignments (id, user_id, role_id, scope) VALUES (?, ?, ?, ?)')
        .bind(EDITOR_ASSIGNMENT_ID, CANONICAL_USERS.editor.id, EDITOR_ROLE_ID, slug),
    ])
    return harness.asUser('editor')
  }

  async function createTemplate(client: TestClient, slug: string, name: string, values: Record<string, unknown> = {}): Promise<TemplateBody> {
    const response = await client.post(`/api/content/${slug}/entry-templates`, { name, values })
    if (response.status !== 201) throw new Error(`template create returned ${response.status}: ${await response.text()}`)
    return response.json<TemplateBody>()
  }

  /** The problem `type` URL's last segment, e.g. `content-entry-template-not-found`. */
  async function problemSlug(response: Response): Promise<string> {
    const { type } = await response.json<ProblemBody>()
    return type.slice(type.lastIndexOf('/') + 1)
  }

  async function countTemplates(slug: string): Promise<number> {
    const row = await harness.db
      .prepare('SELECT COUNT(*) AS n FROM entry_templates WHERE seed_slug = ?')
      .bind(slug)
      .first<{ n: number }>()
    return row?.n ?? -1
  }

  async function storedRow(id: string): Promise<TemplateRow> {
    const row = await harness.db
      .prepare('SELECT name, field_values, updated_by FROM entry_templates WHERE id = ?')
      .bind(id)
      .first<TemplateRow>()
    if (!row) throw new Error(`entry template ${id} not stored`)
    return row
  }

  describe('POST /api/content/:slug/entry-templates', () => {
    it('creates a template from alias-keyed values and stores the blob keyed by br ids', async () => {
      const response = await admin.post('/api/content/posts/entry-templates', {
        name: 'Weekly',
        values: { title: 'Weekly digest', view_count: 7 },
      })

      expect(response.status).toBe(201)
      const body = await response.json<TemplateBody>()
      expect(body.id).toMatch(UUID_V4_PATTERN)
      expect(body.values).toEqual({ title: 'Weekly digest', view_count: 7 })
      const row = await storedRow(body.id)
      expect(JSON.parse(row.field_values)).toEqual({ br_01: { v: 'Weekly digest' }, br_05: { v: 7 } })
    })

    it('accepts a partial template that omits the required title and persists it', async () => {
      const response = await admin.post('/api/content/posts/entry-templates', { name: 'No title', values: { view_count: 1 } })

      expect(response.status).toBe(201)
      expect(await countTemplates('posts')).toBe(1)
    })

    it('stores a confidential value encrypted at rest and returns the plaintext to an admin', async () => {
      const response = await admin.post('/api/content/et_contacts/entry-templates', {
        name: 'Lead',
        values: { name: 'Ada', email: 'ada@example.com' },
      })

      expect(response.status).toBe(201)
      const body = await response.json<TemplateBody>()
      expect(body.values).toEqual({ name: 'Ada', email: 'ada@example.com' })
      const row = await storedRow(body.id)
      expect(row.field_values).not.toContain('ada@example.com')
      expect(JSON.parse(row.field_values).br_02).toHaveProperty('enc')
    })

    it('refuses a restricted field with 422 content-entry-template-restricted-field and persists nothing', async () => {
      const response = await admin.post('/api/content/et_contacts/entry-templates', { name: 'Pin', values: { pin: '1234' } })

      expect(response.status).toBe(422)
      expect(await problemSlug(response)).toBe('content-entry-template-restricted-field')
      expect(await countTemplates('et_contacts')).toBe(0)
    })

    it.each([
      ['an alias the seed lacks', { nope: 1 }],
      ['the envelope column slug', { slug: 'x' }],
    ])('refuses %s with 422 content-entry-template-unknown-field', async (_label, values) => {
      const response = await admin.post('/api/content/posts/entry-templates', { name: 'Unknown', values })

      expect(response.status).toBe(422)
      expect(await problemSlug(response)).toBe('content-entry-template-unknown-field')
      expect(await countTemplates('posts')).toBe(0)
    })

    it('refuses a value that does not fit its field type with 400 content-validation-failed', async () => {
      const response = await admin.post('/api/content/posts/entry-templates', { name: 'Bad', values: { view_count: 'many' } })

      expect(response.status).toBe(400)
      expect(await problemSlug(response)).toBe('content-validation-failed')
      expect(await countTemplates('posts')).toBe(0)
    })

    it('refuses an empty or over-long name with 422 content-invalid-entry-template', async () => {
      const names = ['', '   ', 'x'.repeat(81)]

      for (const name of names) {
        const response = await admin.post('/api/content/posts/entry-templates', { name, values: {} })
        expect(response.status).toBe(422)
        expect(await problemSlug(response)).toBe('content-invalid-entry-template')
      }

      expect(await countTemplates('posts')).toBe(0)
    })

    it('refuses a name already used in the seed, compared case-insensitively after trim, with 409', async () => {
      await createTemplate(admin, 'posts', 'Weekly')

      const response = await admin.post('/api/content/posts/entry-templates', { name: '  weekly ', values: {} })

      expect(response.status).toBe(409)
      expect(await problemSlug(response)).toBe('content-entry-template-name-taken')
      expect(await countTemplates('posts')).toBe(1)
    })

    it('refuses the 21st template of a seed with 409 content-entry-template-limit-reached', async () => {
      // 20 is MAX_ENTRY_TEMPLATES_PER_SEED, the per-seed cap enforced inside the INSERT.
      for (let index = 0; index < 20; index++) await createTemplate(admin, 'posts', `Template ${index}`)

      const response = await admin.post('/api/content/posts/entry-templates', { name: 'One too many', values: {} })

      expect(response.status).toBe(409)
      expect(await problemSlug(response)).toBe('content-entry-template-limit-reached')
      expect(await countTemplates('posts')).toBe(20)
    })

    it('answers 404 content-seed-not-found for an unknown seed even when the body is not JSON', async () => {
      const response = await admin.request('/api/content/ghost/entry-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'not json',
      })

      expect(response.status).toBe(404)
      expect(await problemSlug(response)).toBe('content-seed-not-found')
      expect(await countTemplates('ghost')).toBe(0)
    })

    it('refuses a confidential value from a holder of read and update without create with 403', async () => {
      const editor = await assignEditor('et_contacts', ['content:read', 'content:update'])

      const response = await editor.post('/api/content/et_contacts/entry-templates', {
        name: 'Lead',
        values: { email: 'ada@example.com' },
      })

      expect(response.status).toBe(403)
      expect(await problemSlug(response)).toBe('content-entry-template-confidential-forbidden')
      expect(await countTemplates('et_contacts')).toBe(0)
    })
  })

  describe('GET /api/content/:slug/entry-templates', () => {
    it('lists summaries without values in creation order', async () => {
      await createTemplate(admin, 'posts', 'First', { title: 'a' })
      await createTemplate(admin, 'posts', 'Second', { title: 'b' })

      const response = await admin.get('/api/content/posts/entry-templates')

      expect(response.status).toBe(200)
      const body = await response.json<Array<Record<string, unknown>>>()
      expect(body.map((summary) => summary.name)).toEqual(['First', 'Second'])
      expect(body.every((summary) => !('values' in summary))).toBe(true)
    })

    it('lets a holder of content:read alone list templates', async () => {
      await createTemplate(admin, 'posts', 'Weekly')
      const reader = await assignEditor('posts', ['content:read'])

      const response = await reader.get('/api/content/posts/entry-templates')

      expect(response.status).toBe(200)
      expect((await response.json<TemplateBody[]>()).map((summary) => summary.name)).toEqual(['Weekly'])
    })
  })

  describe('GET /api/content/:slug/entry-templates/:templateId', () => {
    it('conceals a confidential value from a holder of read and update without create', async () => {
      const created = await createTemplate(admin, 'et_contacts', 'Lead', { name: 'Ada', email: 'ada@example.com' })
      const editor = await assignEditor('et_contacts', ['content:read', 'content:update'])

      const response = await editor.get(`/api/content/et_contacts/entry-templates/${created.id}`)

      expect(response.status).toBe(200)
      const body = await response.json<TemplateBody>()
      expect(body.concealed).toEqual(['email'])
      expect(body.values).toEqual({ name: 'Ada' })
    })

    it('drops a stored value whose branch id is not in the seed', async () => {
      const created = await createTemplate(admin, 'posts', 'Stale', { title: 'Kept' })
      // Deliberately stale input: a field deleted from the seed after the template was saved.
      const stored = JSON.parse((await storedRow(created.id)).field_values) as Record<string, unknown>
      await harness.db
        .prepare('UPDATE entry_templates SET field_values = ? WHERE id = ?')
        .bind(JSON.stringify({ ...stored, br_99: { v: 'ghost' } }), created.id)
        .run()

      const response = await admin.get(`/api/content/posts/entry-templates/${created.id}`)

      expect(response.status).toBe(200)
      expect((await response.json<TemplateBody>()).values).toEqual({ title: 'Kept' })
    })

    it('answers 404 content-entry-template-not-found for a template id of another seed', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly')

      const response = await admin.get(`/api/content/et_contacts/entry-templates/${created.id}`)

      expect(response.status).toBe(404)
      expect(await problemSlug(response)).toBe('content-entry-template-not-found')
    })

    it('refuses a holder of content:read alone with 403', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly')
      const reader = await assignEditor('posts', ['content:read'])

      const response = await reader.get(`/api/content/posts/entry-templates/${created.id}`)

      expect(response.status).toBe(403)
      expect((await response.json<{ error: string }>()).error).toBe('forbidden')
    })
  })

  describe('PATCH /api/content/:slug/entry-templates/:templateId', () => {
    it('renames a template, keeps its values, and records the caller in updated_by', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest' })
      const editor = await assignEditor('posts', ['content:read', 'content:update'])

      const response = await editor.patch(`/api/content/posts/entry-templates/${created.id}`, { name: 'Monthly' })

      expect(response.status).toBe(200)
      expect((await response.json<TemplateBody>()).values).toEqual({ title: 'Digest' })
      const row = await storedRow(created.id)
      expect(row.name).toBe('Monthly')
      expect(JSON.parse(row.field_values)).toEqual({ br_01: { v: 'Digest' } })
      expect(row.updated_by).toBe(CANONICAL_USERS.editor.id)
    })

    it('replaces the whole value set, so an alias absent from the body is no longer stored', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest', view_count: 3 })

      const response = await admin.patch(`/api/content/posts/entry-templates/${created.id}`, { values: { view_count: 9 } })

      expect(response.status).toBe(200)
      expect((await response.json<TemplateBody>()).values).toEqual({ view_count: 9 })
      expect(JSON.parse((await storedRow(created.id)).field_values)).toEqual({ br_05: { v: 9 } })
    })

    it('keeps the stored confidential ciphertext byte-identical when a caller who cannot read it replaces the other values', async () => {
      const created = await createTemplate(admin, 'et_contacts', 'Lead', { name: 'Ada', email: 'ada@example.com' })
      const ciphertextBefore = (JSON.parse((await storedRow(created.id)).field_values) as Record<string, { enc: string }>).br_02.enc
      const editor = await assignEditor('et_contacts', ['content:read', 'content:update'])

      const response = await editor.patch(`/api/content/et_contacts/entry-templates/${created.id}`, { values: { name: 'Grace' } })

      expect(response.status).toBe(200)
      const stored = JSON.parse((await storedRow(created.id)).field_values) as Record<string, { v?: string; enc?: string }>
      expect(stored.br_01).toEqual({ v: 'Grace' })
      expect(stored.br_02?.enc).toBe(ciphertextBefore)
    })

    it('refuses a rename to another template name with 409 and leaves the row unchanged', async () => {
      await createTemplate(admin, 'posts', 'Weekly')
      const second = await createTemplate(admin, 'posts', 'Monthly')

      const response = await admin.patch(`/api/content/posts/entry-templates/${second.id}`, { name: 'weekly' })

      expect(response.status).toBe(409)
      expect(await problemSlug(response)).toBe('content-entry-template-name-taken')
      expect((await storedRow(second.id)).name).toBe('Monthly')
    })

    it('refuses an empty body with 422 content-invalid-entry-template', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest' })

      const response = await admin.patch(`/api/content/posts/entry-templates/${created.id}`, {})

      expect(response.status).toBe(422)
      expect(await problemSlug(response)).toBe('content-invalid-entry-template')
      expect((await storedRow(created.id)).name).toBe('Weekly')
    })

    it('answers 404 for an unknown template before reading a non-JSON body', async () => {
      const response = await admin.request('/api/content/posts/entry-templates/00000000-0000-4000-8000-000000000000', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: 'not json',
      })

      expect(response.status).toBe(404)
      expect(await problemSlug(response)).toBe('content-entry-template-not-found')
    })
  })

  describe('DELETE /api/content/:slug/entry-templates/:templateId', () => {
    it('deletes the template with 204 and leaves the seed\'s other templates in place', async () => {
      const doomed = await createTemplate(admin, 'posts', 'Doomed')
      const kept = await createTemplate(admin, 'posts', 'Kept')

      const response = await admin.delete(`/api/content/posts/entry-templates/${doomed.id}`)

      expect(response.status).toBe(204)
      const rows = await harness.db.prepare('SELECT id FROM entry_templates WHERE seed_slug = ?').bind('posts').all<{ id: string }>()
      expect(rows.results.map((row) => row.id)).toEqual([kept.id])
    })

    it('answers 404 for an unknown template and deletes nothing', async () => {
      await createTemplate(admin, 'posts', 'Kept')

      const response = await admin.delete('/api/content/posts/entry-templates/00000000-0000-4000-8000-000000000000')

      expect(response.status).toBe(404)
      expect(await countTemplates('posts')).toBe(1)
    })
  })

  /**
   * Overwrites the stored blob with hand-written `br_` entries. Deliberately malformed input: a field whose
   * type changed or that was deleted after the template was saved cannot be reached through the API.
   */
  async function overwriteStoredValues(templateId: string, stored: Record<string, unknown>): Promise<void> {
    await harness.db
      .prepare('UPDATE entry_templates SET field_values = ? WHERE id = ?')
      .bind(JSON.stringify(stored), templateId)
      .run()
  }

  async function countPosts(): Promise<number> {
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_posts').first<{ n: number }>()
    return row?.n ?? -1
  }

  interface PrefillBody {
    values: Record<string, unknown>
    issues: Array<{ field: string }>
    allValuesDiscarded: boolean
  }
  interface ValidationFailedBody { type: string; errors: Array<{ field: string }> }

  describe('GET /api/content/:slug/entry-templates/:templateId/prefill', () => {
    it('answers 200 with the template alias-keyed values, no issues and allValuesDiscarded false for an admin', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest', view_count: 7 })

      const response = await admin.get(`/api/content/posts/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body).toEqual({ values: { title: 'Digest', view_count: 7 }, issues: [], allValuesDiscarded: false })
    })

    it('returns a confidential value decrypted to a holder of exactly content:read and content:create', async () => {
      const created = await createTemplate(admin, 'et_contacts', 'Lead', { name: 'Ada', email: 'ada@example.com' })
      const editor = await assignEditor('et_contacts', ['content:read', 'content:create'])

      const response = await editor.get(`/api/content/et_contacts/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body.values).toEqual({ name: 'Ada', email: 'ada@example.com' })
    })

    it('leaves out a stored value that no longer fits its field, lists an issue for it and still returns the title', async () => {
      const created = await createTemplate(admin, 'posts', 'Stale', { title: 'Kept' })
      await overwriteStoredValues(created.id, { br_01: { v: 'Kept' }, br_05: { v: 'many' } })

      const response = await admin.get(`/api/content/posts/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body.values).toEqual({ title: 'Kept' })
      expect(body.issues.map((issue) => issue.field)).toEqual(['view_count'])
      expect(body.allValuesDiscarded).toBe(false)
    })

    it('answers allValuesDiscarded true with empty values when every stored branch id left the seed', async () => {
      const created = await createTemplate(admin, 'posts', 'Ghost', { title: 'Gone' })
      await overwriteStoredValues(created.id, { br_98: { v: 'ghost' }, br_99: { v: 'ghost' } })

      const response = await admin.get(`/api/content/posts/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body).toEqual({ values: {}, issues: [], allValuesDiscarded: true })
    })

    it('answers allValuesDiscarded false with empty values for a template saved empty', async () => {
      const created = await createTemplate(admin, 'posts', 'Empty')

      const response = await admin.get(`/api/content/posts/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body).toEqual({ values: {}, issues: [], allValuesDiscarded: false })
    })

    it('refuses a holder of content:create without content:read with 403 forbidden', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest' })
      const creator = await assignEditor('posts', ['content:create'])

      const response = await creator.get(`/api/content/posts/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(403)
      expect((await response.json<{ error: string }>()).error).toBe('forbidden')
    })

    it('refuses a holder of content:read and content:update without content:create with 403 forbidden', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest' })
      const editor = await assignEditor('posts', ['content:read', 'content:update'])

      const response = await editor.get(`/api/content/posts/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(403)
      expect((await response.json<{ error: string }>()).error).toBe('forbidden')
    })

    it('answers 404 content-entry-template-not-found for a template id of another seed', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly')

      const response = await admin.get(`/api/content/et_contacts/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(404)
      expect(await problemSlug(response)).toBe('content-entry-template-not-found')
    })
  })

  describe('POST /api/content/:slug/entry-templates/:templateId/entries', () => {
    interface PostRow { slug: string; status: string; title: string | null; view_count: number | null }

    async function postRow(id: string): Promise<PostRow | null> {
      return harness.db
        .prepare('SELECT slug, status, title, view_count FROM content_posts WHERE id = ?')
        .bind(id)
        .first<PostRow>()
    }

    it('creates an entry from the template values and answers 201 with a UUIDv4 id', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest', view_count: 7 })

      const response = await admin.post(`/api/content/posts/entry-templates/${created.id}/entries`, {})

      expect(response.status).toBe(201)
      const body = await response.json<{ id: string }>()
      expect(body.id).toMatch(UUID_V4_PATTERN)
      const row = await postRow(body.id)
      expect(row?.title).toBe('Digest')
      expect(row?.view_count).toBe(7)
    })

    it('lets a body value replace the template value for the same alias and keeps the other template values', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest', view_count: 7 })

      const response = await admin.post(`/api/content/posts/entry-templates/${created.id}/entries`, { title: 'Override' })

      expect(response.status).toBe(201)
      const body = await response.json<{ id: string }>()
      const row = await postRow(body.id)
      expect(row?.title).toBe('Override')
      expect(row?.view_count).toBe(7)
    })

    it('applies slug and status from the body', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest' })

      const response = await admin.post(`/api/content/posts/entry-templates/${created.id}/entries`, { slug: 'from-template', status: 'review' })

      expect(response.status).toBe(201)
      const body = await response.json<{ id: string }>()
      const row = await postRow(body.id)
      expect(row?.slug).toBe('from-template')
      expect(row?.status).toBe('review')
    })

    it('refuses with 400 content-validation-failed when the required title is in neither the template nor the body', async () => {
      const created = await createTemplate(admin, 'posts', 'No title', { view_count: 1 })

      const response = await admin.post(`/api/content/posts/entry-templates/${created.id}/entries`, {})

      expect(response.status).toBe(400)
      const body = await response.json<ValidationFailedBody>()
      expect(body.errors.map((error) => error.field)).toContain('title')
      expect(await countPosts()).toBe(0)
    })

    it('refuses with 400 content-validation-failed naming view_count when a stale template value is not overridden', async () => {
      const created = await createTemplate(admin, 'posts', 'Stale', { title: 'Kept' })
      await overwriteStoredValues(created.id, { br_01: { v: 'Kept' }, br_05: { v: 'many' } })

      const response = await admin.post(`/api/content/posts/entry-templates/${created.id}/entries`, {})

      expect(response.status).toBe(400)
      const body = await response.json<ValidationFailedBody>()
      expect(body.errors.map((error) => error.field)).toContain('view_count')
      expect(await countPosts()).toBe(0)
    })

    it('creates the entry when the body overrides the stale value', async () => {
      const created = await createTemplate(admin, 'posts', 'Stale', { title: 'Kept' })
      await overwriteStoredValues(created.id, { br_01: { v: 'Kept' }, br_05: { v: 'many' } })

      const response = await admin.post(`/api/content/posts/entry-templates/${created.id}/entries`, { view_count: 4 })

      expect(response.status).toBe(201)
      const body = await response.json<{ id: string }>()
      const row = await postRow(body.id)
      expect(row?.title).toBe('Kept')
      expect(row?.view_count).toBe(4)
    })

    it('applies a confidential template value for a holder of exactly content:read and content:create', async () => {
      const created = await createTemplate(admin, 'et_contacts', 'Lead', { name: 'Ada', email: 'ada@example.com' })
      const editor = await assignEditor('et_contacts', ['content:read', 'content:create'])

      const response = await editor.post(`/api/content/et_contacts/entry-templates/${created.id}/entries`, {})

      expect(response.status).toBe(201)
      const body = await response.json<{ id: string }>()
      const entry = await admin.get(`/api/content/et_contacts/${body.id}`)
      expect((await entry.json<{ data: { email: string } }>()).data.email).toBe('ada@example.com')
    })

    it('refuses a holder of content:create without content:read with 403 forbidden and creates no entry', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest' })
      const creator = await assignEditor('posts', ['content:create'])

      const response = await creator.post(`/api/content/posts/entry-templates/${created.id}/entries`, {})

      expect(response.status).toBe(403)
      expect((await response.json<{ error: string }>()).error).toBe('forbidden')
      expect(await countPosts()).toBe(0)
    })

    it('answers 404 for an unknown template before reading a non-JSON body and creates no entry', async () => {
      const response = await admin.request('/api/content/posts/entry-templates/00000000-0000-4000-8000-000000000000/entries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'not json',
      })

      expect(response.status).toBe(404)
      expect(await problemSlug(response)).toBe('content-entry-template-not-found')
      expect(await countPosts()).toBe(0)
    })

    it('records one content create activity entry for the new entry id, as a direct create does', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly', { title: 'Digest' })

      const response = await admin.post(`/api/content/posts/entry-templates/${created.id}/entries`, {})

      expect(response.status).toBe(201)
      const body = await response.json<{ id: string }>()
      const rows = await harness.db
        .prepare('SELECT entity_type FROM activity_logs WHERE entity_id = ? AND action = ?')
        .bind(body.id, 'create')
        .all<{ entity_type: string }>()
      expect(rows.results.map((row) => row.entity_type)).toEqual(['content'])
    })
  })

  describe('activity log', () => {
    interface ActivityRow { action: string; entity_type: string; details: string | null }

    async function activityRows(entityId: string, action: string): Promise<ActivityRow[]> {
      const rows = await harness.db
        .prepare('SELECT action, entity_type, details FROM activity_logs WHERE entity_id = ? AND action = ?')
        .bind(entityId, action)
        .all<ActivityRow>()
      return rows.results
    }

    function detailsName(row: ActivityRow | undefined): string | undefined {
      return (JSON.parse(row?.details ?? '{}') as { name?: string }).name
    }

    it('creating a template records an entry_template activity entry carrying its name', async () => {
      const response = await admin.post('/api/content/posts/entry-templates', { name: 'Weekly', values: {} })

      expect(response.status).toBe(201)
      const { id } = await response.json<TemplateBody>()
      const rows = await activityRows(id, 'create')
      expect(rows).toHaveLength(1)
      expect(rows[0]?.entity_type).toBe('entry_template')
      expect(detailsName(rows[0])).toBe('Weekly')
    })

    it('updating a template records an entry_template activity entry carrying its new name', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly')

      const response = await admin.patch(`/api/content/posts/entry-templates/${created.id}`, { name: 'Monthly' })

      expect(response.status).toBe(200)
      const rows = await activityRows(created.id, 'update')
      expect(rows).toHaveLength(1)
      expect(rows[0]?.entity_type).toBe('entry_template')
      expect(detailsName(rows[0])).toBe('Monthly')
    })

    it('deleting a template records an entry_template activity entry carrying its name', async () => {
      const created = await createTemplate(admin, 'posts', 'Weekly')

      const response = await admin.delete(`/api/content/posts/entry-templates/${created.id}`)

      expect(response.status).toBe(204)
      const rows = await activityRows(created.id, 'delete')
      expect(rows).toHaveLength(1)
      expect(rows[0]?.entity_type).toBe('entry_template')
      expect(detailsName(rows[0])).toBe('Weekly')
    })
  })
})
