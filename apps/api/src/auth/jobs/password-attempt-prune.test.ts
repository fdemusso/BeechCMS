// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { PASSWORD_ATTEMPT_LIMIT, type IClock } from '@beechcms/core'
import { D1TestDatabase } from '../../../test/helpers/d1-test-database'
import { isPasswordAttemptPruneTick, prunePasswordAttempts } from './password-attempt-prune'

const NOW = 1_700_000_000
const clock: IClock = { now: () => NOW * 1000, nowSeconds: () => NOW }

describe('isPasswordAttemptPruneTick', () => {
  it('fires on the minutes that are a multiple of the window length and on no other', () => {
    const ticks = [0, 14, 15, 30, 44, 45].map((minute) => isPasswordAttemptPruneTick(Date.UTC(2026, 0, 1, 10, minute)))

    expect(ticks).toEqual([true, false, true, true, false, true])
  })
})

describe('prunePasswordAttempts', () => {
  let db: D1TestDatabase

  beforeEach(() => {
    db = new D1TestDatabase()
  })

  it('deletes windows that have elapsed and keeps the open ones', async () => {
    await db
      .prepare('INSERT INTO password_attempts (account_key, attempt_count, window_started_at) VALUES (?, 11, ?), (?, 3, ?)')
      .bind('elapsed', NOW - PASSWORD_ATTEMPT_LIMIT.windowSeconds, 'open', NOW - PASSWORD_ATTEMPT_LIMIT.windowSeconds + 1)
      .run()

    const deleted = await prunePasswordAttempts(db, clock)

    expect(deleted).toBe(1)
    const { results } = await db.prepare('SELECT account_key FROM password_attempts').all<{ account_key: string }>()
    expect(results).toEqual([{ account_key: 'open' }])
  })
})
