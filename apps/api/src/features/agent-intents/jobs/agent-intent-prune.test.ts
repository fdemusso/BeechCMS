// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import type { IClock } from '@beechcms/core'
import { D1TestDatabase } from '../../../../test/helpers/d1-test-database'
import { seedTestUsers } from '../../../../test/helpers/seed-fixtures'
import { TEST_USERS } from '../../../../test/fixtures'
import {
  AGENT_INTENT_PRUNE_BATCH,
  AGENT_INTENT_RETENTION_DAYS,
  isAgentIntentPruneTick,
  pruneAgentIntents,
} from './agent-intent-prune'

const NOW = 1_700_000_000
const CUTOFF = NOW - AGENT_INTENT_RETENTION_DAYS * 86_400
const clock: IClock = { now: () => NOW * 1000, nowSeconds: () => NOW }

describe('isAgentIntentPruneTick', () => {
  it('fires once per hour', () => {
    const ticks = Array.from({ length: 60 }, (_, minute) => isAgentIntentPruneTick(Date.UTC(2026, 0, 1, 10, minute)))

    expect(ticks.filter(Boolean)).toHaveLength(1)
  })
})

describe('pruneAgentIntents', () => {
  let db: D1TestDatabase
  let userId: string

  beforeEach(async () => {
    db = new D1TestDatabase()
    await seedTestUsers(db, TEST_USERS)
    userId = (await db.prepare('SELECT id FROM users LIMIT 1').first<{ id: string }>())!.id
  })

  const COLUMNS = '(id, user_id, client_id, operation_id, method, path, body_hash, risk, summary, status, created_at, expires_at)'

  const insert = (id: string, status: string, expiresAt: number) =>
    db
      .prepare(`INSERT INTO agent_intents ${COLUMNS} VALUES (?, ?, 'app', 'content.delete', 'DELETE', '/', 'h', 'destructive', 's', ?, ?, ?)`)
      .bind(id, userId, status, expiresAt - 600, expiresAt)
      .run()

  const remainingIds = async () =>
    (await db.prepare('SELECT id FROM agent_intents ORDER BY id').all<{ id: string }>()).results.map((row) => row.id)

  it.each(['pending', 'approved', 'rejected', 'executed', 'failed', 'expired'])(
    'deletes %s intents past the retention window and keeps those still inside it',
    async (status) => {
      await insert('old', status, CUTOFF - 1)
      await insert('recent', status, CUTOFF)

      const deleted = await pruneAgentIntents(db, clock)

      expect(deleted).toBe(1)
      expect(await remainingIds()).toEqual(['recent'])
    },
  )

  it('deletes at most one batch per run, oldest first', async () => {
    await db
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
         INSERT INTO agent_intents ${COLUMNS}
         SELECT 'n' || i, ?, 'app', 'content.delete', 'DELETE', '/', 'h', 'destructive', 's', 'executed', 0, ? - i FROM n`,
      )
      .bind(AGENT_INTENT_PRUNE_BATCH + 1, userId, CUTOFF)
      .run()

    const deleted = await pruneAgentIntents(db, clock)

    expect(deleted).toBe(AGENT_INTENT_PRUNE_BATCH)
    expect(await remainingIds()).toEqual(['n1'])
  })
})
