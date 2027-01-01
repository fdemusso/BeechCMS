// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const migration = (name: string) => readFileSync(join(__dirname, '../../../../migrations', name), 'utf8')

describe('migration 0063', () => {
  it('expires the intents that were waiting without a version and leaves the decided ones alone', () => {
    const db = new DatabaseSync(':memory:')
    const createTable = /CREATE TABLE IF NOT EXISTS agent_intents[\s\S]*?\n\);/.exec(migration('0046_agent_intents.sql'))![0]
    db.exec('CREATE TABLE users (id TEXT PRIMARY KEY)')
    db.exec("INSERT INTO users VALUES ('u1')")
    db.exec(createTable)
    const insert = db.prepare(`INSERT INTO agent_intents
      (id, user_id, client_id, operation_id, method, path, body_hash, risk, summary, status, created_at, expires_at)
      VALUES (?, 'u1', 'app', 'content.delete', 'DELETE', '/', 'h', 'destructive', 's', ?, 0, 4000000000)`)
    for (const status of ['pending', 'rejected', 'executed']) insert.run(status, status)

    db.exec(migration('0063_agent_intent_preconditions.sql'))

    const rows = db.prepare('SELECT id, status, if_match, decided_at IS NOT NULL AS decided FROM agent_intents ORDER BY id').all()
    expect(rows.map((row) => ({ ...row }))).toEqual([
      { id: 'executed', status: 'executed', if_match: null, decided: 0 },
      { id: 'pending', status: 'expired', if_match: null, decided: 1 },
      { id: 'rejected', status: 'rejected', if_match: null, decided: 0 },
    ])
  })
})
