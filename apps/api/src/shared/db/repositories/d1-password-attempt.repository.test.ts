// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import type { AttemptLimit } from '@beechcms/core'
import { D1TestDatabase } from '../../../../test/helpers/d1-test-database'
import { D1PasswordAttemptRepository } from './d1-password-attempt.repository'

const KEY = 'a'.repeat(64)
const OTHER_KEY = 'b'.repeat(64)
const NOW = 1_700_000_000
const LIMIT: AttemptLimit = { maxAttempts: 3, windowSeconds: 900 }

interface AttemptRow {
  attempt_count: number
  window_started_at: number
}

describe('D1PasswordAttemptRepository', () => {
  let db: D1TestDatabase
  let repository: D1PasswordAttemptRepository

  beforeEach(() => {
    db = new D1TestDatabase()
    repository = new D1PasswordAttemptRepository(db)
  })

  async function reserveTimes(count: number, key = KEY, nowSeconds = NOW): Promise<void> {
    for (let attempt = 0; attempt < count; attempt++) await repository.reserve(key, nowSeconds, LIMIT)
  }

  function readRow(key = KEY): Promise<AttemptRow | null> {
    return db
      .prepare('SELECT attempt_count, window_started_at FROM password_attempts WHERE account_key = ?')
      .bind(key)
      .first<AttemptRow>()
  }

  describe('reserve', () => {
    it('the first attempt opens a window at the current second and is allowed', async () => {
      const reservation = await repository.reserve(KEY, NOW, LIMIT)

      expect(reservation).toEqual({ allowed: true, isFirstRefusal: false, windowStartedAt: NOW })
      expect(await readRow()).toEqual({ attempt_count: 1, window_started_at: NOW })
    })

    it('the attempt after maxAttempts is refused and keeps the window start', async () => {
      await reserveTimes(LIMIT.maxAttempts)

      const reservation = await repository.reserve(KEY, NOW + 60, LIMIT)

      expect(reservation).toEqual({ allowed: false, isFirstRefusal: true, windowStartedAt: NOW })
      expect(await readRow()).toEqual({ attempt_count: LIMIT.maxAttempts + 1, window_started_at: NOW })
    })

    it('refused attempts stop the count at maxAttempts + 2', async () => {
      await reserveTimes(LIMIT.maxAttempts + 5)

      const row = await readRow()

      expect(row?.attempt_count).toBe(LIMIT.maxAttempts + 2)
    })

    it('exactly one of many parallel refusals is the first one', async () => {
      await reserveTimes(LIMIT.maxAttempts)

      const refusals = await Promise.all(Array.from({ length: 5 }, () => repository.reserve(KEY, NOW, LIMIT)))

      expect(refusals.every((refusal) => !refusal.allowed)).toBe(true)
      expect(refusals.filter((refusal) => refusal.isFirstRefusal)).toHaveLength(1)
    })

    it('an attempt windowSeconds after the window opened restarts it at one', async () => {
      await reserveTimes(LIMIT.maxAttempts + 1)

      const reservation = await repository.reserve(KEY, NOW + LIMIT.windowSeconds, LIMIT)

      expect(reservation).toEqual({ allowed: true, isFirstRefusal: false, windowStartedAt: NOW + LIMIT.windowSeconds })
      expect(await readRow()).toEqual({ attempt_count: 1, window_started_at: NOW + LIMIT.windowSeconds })
    })

    it('a full window for one key leaves another key untouched', async () => {
      await reserveTimes(LIMIT.maxAttempts + 1)

      const reservation = await repository.reserve(OTHER_KEY, NOW, LIMIT)

      expect(reservation.allowed).toBe(true)
      expect((await readRow(OTHER_KEY))?.attempt_count).toBe(1)
    })
  })

  describe('clear', () => {
    it('deletes the window of the key and only that one', async () => {
      await reserveTimes(2)
      await reserveTimes(2, OTHER_KEY)

      await repository.clear(KEY)

      expect(await readRow()).toBeNull()
      expect((await readRow(OTHER_KEY))?.attempt_count).toBe(2)
    })
  })

  describe('deleteExpired', () => {
    it('deletes windows opened at or before the cut-off and keeps newer ones', async () => {
      await reserveTimes(1, KEY, NOW - LIMIT.windowSeconds)
      await reserveTimes(1, OTHER_KEY, NOW - LIMIT.windowSeconds + 1)

      const deleted = await repository.deleteExpired(NOW - LIMIT.windowSeconds)

      expect(deleted).toBe(1)
      expect(await readRow()).toBeNull()
      expect(await readRow(OTHER_KEY)).not.toBeNull()
    })
  })
})
