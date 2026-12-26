// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import type { IClock } from '@beechcms/core'
import { D1TestDatabase } from '../../../test/helpers/d1-test-database'
import { isSubmissionRecordPruneTick, pruneSubmissionRecords } from './submission-record-prune'

const NOW = 1_700_000_000
const clock: IClock = { now: () => NOW * 1000, nowSeconds: () => NOW }

describe('isSubmissionRecordPruneTick', () => {
  it('fires once an hour', () => {
    const minutes = Array.from({ length: 60 }, (_, minute) => minute)

    const firing = minutes.filter((minute) => isSubmissionRecordPruneTick(Date.UTC(2026, 0, 1, 10, minute)))

    expect(firing).toEqual([7])
  })
})

describe('pruneSubmissionRecords', () => {
  let db: D1TestDatabase

  beforeEach(() => {
    db = new D1TestDatabase()
  })

  it('deletes expired idempotency records and time-trap tokens and keeps the live ones', async () => {
    await db
      .prepare(`INSERT INTO public_idempotency_keys (idempotency_key, request_fingerprint, response_status, response_body, created_at, expires_at)
                VALUES ('expired', 'f', 201, '{}', 0, ?), ('live', 'f', 201, '{}', 0, ?)`)
      .bind(NOW - 1, NOW + 1)
      .run()
    await db
      .prepare(`INSERT INTO public_time_trap_tokens (token_hash, used_at, expires_at) VALUES ('expired', 0, ?), ('live', 0, ?)`)
      .bind(NOW - 1, NOW + 1)
      .run()

    await pruneSubmissionRecords(db, clock)

    const records = await db.prepare('SELECT idempotency_key FROM public_idempotency_keys').all<{ idempotency_key: string }>()
    const tokens = await db.prepare('SELECT token_hash FROM public_time_trap_tokens').all<{ token_hash: string }>()
    expect(records.results).toEqual([{ idempotency_key: 'live' }])
    expect(tokens.results).toEqual([{ token_hash: 'live' }])
  })
})
