// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Content slice — integration tier. Date expressions in entry templates: refusal at save, as-written authoring
 * reads, and resolution on `prefill` and create-from-template, against real D1 through the full middleware chain.
 * Template storage and use without expressions live in content-entry-templates.integration.test.ts.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { defineSeed } from '@beechcms/core'
import { CANONICAL_SEEDS, createTestHarness, UUID_V4_PATTERN, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

// Rule 3.5 exception: the canonical seeds have no date branch and no localized branch, so the expression
// routes need their own seed (same justification as et_contacts in content-entry-templates.integration.test.ts).
const eventsSeed = defineSeed({
  slug: 'et_events',
  label: 'et_events',
  labelPlural: 'et_events',
  displayNameAlias: 'title',
  branches: [
    { id: 'br_01', alias: 'title', label: 'Title', type: 'text', requiredOnCreate: true },
    { id: 'br_02', alias: 'summary', label: 'Summary', type: 'text', localized: true },
    { id: 'br_03', alias: 'publish_on', label: 'Publish on', type: 'date' },
    { id: 'br_04', alias: 'starts_at', label: 'Starts at', type: 'date', format: 'datetime' },
    { id: 'br_05', alias: 'attendees', label: 'Attendees', type: 'number' },
    { id: 'br_06', alias: 'meta', label: 'Meta', type: 'json' },
  ],
})

const EXPECTED_SYNTAX = 'entry-template-expression'
const EXPECTED_FIELD = 'entry-template-expression-field'
const EXPECTED_WHOLE_VALUE = 'entry-template-expression-whole-value'

interface TemplateBody {
  id: string
  values: Record<string, unknown>
}
interface PrefillBody {
  values: Record<string, unknown>
  issues: Array<{ field: string; expected: string }>
  allValuesDiscarded: boolean
}
interface ProblemBody {
  type: string
  errors: Array<{ field: string; expected: string; received: string }>
}
interface TemplateRow {
  field_values: string
  updated_at: number
}
interface EventRow {
  title: string
  publish_on: number | null
  attendees: number | null
}

describe('content slice — entry template expressions (real D1)', () => {
  let harness: TestHarness
  let admin: TestClient

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // 2026-03-28 23:30 UTC is 00:30 on 2026-03-29 in Europe/Rome: the zones disagree on today's date.
    harness = await createTestHarness({
      db: env.DB,
      seeds: [...CANONICAL_SEEDS, eventsSeed],
      nowMs: Date.UTC(2026, 2, 28, 23, 30),
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    admin = await harness.asUser('admin')
    // site_settings is a shared key-value table the harness never resets between tests. Without a row the
    // timezone defaults to Europe/Rome (site-settings.repository.d1.ts:L12).
    await harness.db.prepare('DELETE FROM site_settings').run()
  })

  async function createTemplate(name: string, values: Record<string, unknown>): Promise<TemplateBody> {
    const response = await admin.post('/api/content/et_events/entry-templates', { name, values })
    if (response.status !== 201) throw new Error(`template create returned ${response.status}: ${await response.text()}`)
    return response.json<TemplateBody>()
  }

  /** The problem `type` URL's last segment, e.g. `content-validation-failed`. */
  async function problemSlug(response: Response): Promise<string> {
    const { type } = await response.json<ProblemBody>()
    return type.slice(type.lastIndexOf('/') + 1)
  }

  async function configureSettings(settings: Record<string, unknown>): Promise<void> {
    const response = await admin.put('/api/settings', settings)
    if (response.status !== 200) throw new Error(`settings update returned ${response.status}`)
  }

  async function countTemplates(): Promise<number> {
    const row = await harness.db
      .prepare('SELECT COUNT(*) AS n FROM entry_templates WHERE seed_slug = ?')
      .bind('et_events')
      .first<{ n: number }>()
    return row?.n ?? -1
  }

  async function countEvents(): Promise<number> {
    const row = await harness.db.prepare('SELECT COUNT(*) AS n FROM content_et_events').first<{ n: number }>()
    return row?.n ?? -1
  }

  async function storedRow(id: string): Promise<TemplateRow> {
    const row = await harness.db
      .prepare('SELECT field_values, updated_at FROM entry_templates WHERE id = ?')
      .bind(id)
      .first<TemplateRow>()
    if (!row) throw new Error(`entry template ${id} not stored`)
    return row
  }

  async function eventRow(id: string): Promise<EventRow> {
    const row = await harness.db
      .prepare('SELECT title, publish_on, attendees FROM content_et_events WHERE id = ?')
      .bind(id)
      .first<EventRow>()
    if (!row) throw new Error(`event ${id} not stored`)
    return row
  }

  /**
   * Overwrites the stored blob with hand-written `br_` entries. Deliberately malformed input: a field whose
   * type changed after the template was saved cannot be reached through the API.
   */
  async function overwriteStoredValues(templateId: string, stored: Record<string, unknown>): Promise<void> {
    await harness.db
      .prepare('UPDATE entry_templates SET field_values = ? WHERE id = ?')
      .bind(JSON.stringify(stored), templateId)
      .run()
  }

  describe('POST /api/content/:slug/entry-templates', () => {
    it('stores expressions as written and returns them unresolved on read', async () => {
      const response = await admin.post('/api/content/et_events/entry-templates', {
        name: 'Weekly',
        values: { title: 'Weekly {{today}}', publish_on: '{{today+7}}' },
      })

      expect(response.status).toBe(201)
      const created = await response.json<TemplateBody>()
      const read = await admin.get(`/api/content/et_events/entry-templates/${created.id}`)
      expect(read.status).toBe(200)
      const body = await read.json<TemplateBody>()
      expect(body.values).toEqual({ title: 'Weekly {{today}}', publish_on: '{{today+7}}' })
      const row = await storedRow(created.id)
      expect(JSON.parse(row.field_values)).toEqual({ br_01: { v: 'Weekly {{today}}' }, br_03: { v: '{{today+7}}' } })
    })

    it('refuses a mistyped expression in a text field with 400 and the syntax token', async () => {
      const response = await admin.post('/api/content/et_events/entry-templates', {
        name: 'Typo',
        values: { title: 'Weekly {{tdoay}}' },
      })

      expect(response.status).toBe(400)
      expect(await problemSlug(response.clone())).toBe('content-validation-failed')
      const body = await response.json<ProblemBody>()
      expect(body.errors[0]).toMatchObject({ field: 'title', expected: EXPECTED_SYNTAX, received: '{{tdoay}}' })
      expect(await countTemplates()).toBe(0)
    })

    it('refuses an expression in a number field with 400 and the field token', async () => {
      const response = await admin.post('/api/content/et_events/entry-templates', {
        name: 'Number',
        values: { attendees: '{{today+1}}' },
      })

      expect(response.status).toBe(400)
      const body = await response.json<ProblemBody>()
      expect(body.errors[0]).toMatchObject({ field: 'attendees', expected: EXPECTED_FIELD, received: 'number' })
      expect(await countTemplates()).toBe(0)
    })

    it('refuses an expression mixed with text in a date field with 400 and the whole-value token', async () => {
      const response = await admin.post('/api/content/et_events/entry-templates', {
        name: 'Mixed',
        values: { publish_on: 'Due {{today}}' },
      })

      expect(response.status).toBe(400)
      const body = await response.json<ProblemBody>()
      expect(body.errors[0]).toMatchObject({ field: 'publish_on', expected: EXPECTED_WHOLE_VALUE })
      expect(await countTemplates()).toBe(0)
    })

    it('refuses an expression inside a json field with 400 and the field token', async () => {
      const response = await admin.post('/api/content/et_events/entry-templates', {
        name: 'Json',
        values: { meta: { due: '{{today}}' } },
      })

      expect(response.status).toBe(400)
      const body = await response.json<ProblemBody>()
      expect(body.errors[0]).toMatchObject({ field: 'meta', expected: EXPECTED_FIELD, received: 'json' })
      expect(await countTemplates()).toBe(0)
    })

    it('accepts an escaped opener and stores the backslash', async () => {
      const response = await admin.post('/api/content/et_events/entry-templates', {
        name: 'Escaped',
        values: { title: '\\{{today}}' },
      })

      expect(response.status).toBe(201)
      const created = await response.json<TemplateBody>()
      const row = await storedRow(created.id)
      expect(JSON.parse(row.field_values)).toEqual({ br_01: { v: '\\{{today}}' } })
    })
  })

  describe('PATCH /api/content/:slug/entry-templates/:templateId', () => {
    it('refuses replacement values holding an invalid expression and leaves the row untouched', async () => {
      const created = await createTemplate('Weekly', { title: 'Weekly {{today}}' })
      const before = await storedRow(created.id)

      const response = await admin.patch(`/api/content/et_events/entry-templates/${created.id}`, {
        values: { title: 'Weekly {{tdoay}}' },
      })

      expect(response.status).toBe(400)
      const body = await response.json<ProblemBody>()
      expect(body.errors[0]).toMatchObject({ field: 'title', expected: EXPECTED_SYNTAX })
      expect(await storedRow(created.id)).toEqual(before)
    })
  })

  describe('GET /api/content/:slug/entry-templates/:templateId/prefill', () => {
    it('resolves today in the default site timezone and now as a UTC instant', async () => {
      const created = await createTemplate('Weekly', {
        title: 'Weekly {{today}}',
        publish_on: '{{today+7}}',
        starts_at: '{{now}}',
      })

      const response = await admin.get(`/api/content/et_events/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body.values).toEqual({
        title: 'Weekly 2026-03-29',
        publish_on: '2026-04-05',
        starts_at: '2026-03-28T23:30:00Z',
      })
      expect(body.issues).toEqual([])
    })

    it('resolves today in the configured site timezone', async () => {
      const created = await createTemplate('Weekly', { title: 'Weekly {{today}}' })
      await configureSettings({ timezone: 'UTC' })

      const response = await admin.get(`/api/content/et_events/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body.values).toEqual({ title: 'Weekly 2026-03-28' })
    })

    it('returns an escaped opener as the literal expression text', async () => {
      const created = await createTemplate('Escaped', { title: '\\{{today}}' })

      const response = await admin.get(`/api/content/et_events/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body.values).toEqual({ title: '{{today}}' })
    })

    it('resolves each locale of a localized text', async () => {
      await configureSettings({ locales: ['it', 'en'], defaultLocale: 'it' })
      const created = await createTemplate('Localized', {
        summary: { en: 'Week {{today}}', it: 'Settimana {{today}}' },
      })

      const response = await admin.get(`/api/content/et_events/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body.values).toEqual({ summary: { en: 'Week 2026-03-29', it: 'Settimana 2026-03-29' } })
    })

    it('leaves out a stored expression whose field no longer takes one and lists an issue for it', async () => {
      const created = await createTemplate('Stale', { title: 'Kept' })
      await overwriteStoredValues(created.id, { br_01: { v: 'Kept' }, br_05: { v: '{{today}}' } })

      const response = await admin.get(`/api/content/et_events/entry-templates/${created.id}/prefill`)

      expect(response.status).toBe(200)
      const body = await response.json<PrefillBody>()
      expect(body.values).toEqual({ title: 'Kept' })
      expect(body.issues).toEqual([expect.objectContaining({ field: 'attendees', expected: EXPECTED_FIELD })])
    })
  })

  describe('POST /api/content/:slug/entry-templates/:templateId/entries', () => {
    it('creates an entry holding the resolved values', async () => {
      const created = await createTemplate('Weekly', { title: 'Weekly {{today}}', publish_on: '{{today+7}}' })

      const response = await admin.post(`/api/content/et_events/entry-templates/${created.id}/entries`, {})

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      expect(id).toMatch(UUID_V4_PATTERN)
      // The engine stores a date as unix seconds at 00:00 UTC.
      const publishOnSeconds = Date.UTC(2026, 3, 5) / 1000
      expect(await eventRow(id)).toMatchObject({ title: 'Weekly 2026-03-29', publish_on: publishOnSeconds })
    })

    it('lets a body value replace the template expression', async () => {
      const created = await createTemplate('Weekly', { title: 'Weekly {{today}}' })

      const response = await admin.post(`/api/content/et_events/entry-templates/${created.id}/entries`, { title: 'Custom' })

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      expect(await eventRow(id)).toMatchObject({ title: 'Custom' })
    })

    it('refuses with 400 naming attendees when a stale expression is not overridden', async () => {
      const created = await createTemplate('Stale', { title: 'Kept' })
      await overwriteStoredValues(created.id, { br_01: { v: 'Kept' }, br_05: { v: '{{today}}' } })

      const response = await admin.post(`/api/content/et_events/entry-templates/${created.id}/entries`, {})

      expect(response.status).toBe(400)
      expect(await problemSlug(response.clone())).toBe('content-validation-failed')
      const body = await response.json<ProblemBody>()
      expect(body.errors.map((error) => error.field)).toEqual(['attendees'])
      expect(await countEvents()).toBe(0)
    })

    it('creates the entry when the body overrides the stale expression', async () => {
      const created = await createTemplate('Stale', { title: 'Kept' })
      await overwriteStoredValues(created.id, { br_01: { v: 'Kept' }, br_05: { v: '{{today}}' } })

      const response = await admin.post(`/api/content/et_events/entry-templates/${created.id}/entries`, { attendees: 3 })

      expect(response.status).toBe(201)
      const { id } = await response.json<{ id: string }>()
      expect(await eventRow(id)).toMatchObject({ title: 'Kept', attendees: 3 })
    })
  })
})
