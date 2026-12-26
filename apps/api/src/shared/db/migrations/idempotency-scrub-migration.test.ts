// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { D1TestDatabase } from '../../../../test/helpers/d1-test-database'

const MIGRATION_SQL = readFileSync(join(import.meta.dirname, '../../../../migrations/0058_scrub_idempotency_responses.sql'), 'utf8')
const FAR_FUTURE = 4_000_000_000

describe('0058_scrub_idempotency_responses', () => {
  it('drops expired and unreadable records and reduces live ones to id and slug', async () => {
    const db = new D1TestDatabase()
    const insert = 'INSERT INTO public_idempotency_keys (idempotency_key, request_fingerprint, response_status, response_body, created_at, expires_at) VALUES (?, ?, 201, ?, 0, ?)'
    const fullResponse = JSON.stringify({ success: true, id: 'e1', slug: 'mario', data: { fiscal_code: 'RSSMRA80A01H501U' }, meta: { seed: 'leads' } })
    await db.prepare(insert).bind('live', 'f1', fullResponse, FAR_FUTURE).run()
    await db.prepare(insert).bind('expired', 'f2', fullResponse, 1).run()
    await db.prepare(insert).bind('unreadable', 'f3', 'not json', FAR_FUTURE).run()

    for (const statement of MIGRATION_SQL.replace(/^--.*$/gm, '').split(';').filter((sql) => sql.trim())) {
      await db.prepare(statement).run()
    }

    const { results } = await db.prepare('SELECT idempotency_key, request_fingerprint, response_body FROM public_idempotency_keys').all()
    expect(results).toEqual([{ idempotency_key: 'live', request_fingerprint: 'f1', response_body: '{"id":"e1","slug":"mario"}' }])
  })
})
