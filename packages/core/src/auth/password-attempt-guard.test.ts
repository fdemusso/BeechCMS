// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import type { AttemptLimit } from './attempt-limit.js'
import type { IPasswordAttemptRepository, PasswordAttemptReservation } from './password-attempt.repository.js'
import { PASSWORD_ATTEMPT_LIMIT, PasswordAttemptGuard } from './password-attempt-guard.js'

const START_SECONDS = 1_700_000_000
const EMAIL = 'ada@example.com'

/** Mirrors the fixed-window contract of IPasswordAttemptRepository; the D1 statement is covered by its own test. */
class InMemoryPasswordAttemptRepository implements IPasswordAttemptRepository {
  readonly windows = new Map<string, { count: number; startedAt: number }>()
  lastDeleteCutoff: number | null = null

  async reserve(accountKey: string, nowSeconds: number, limit: AttemptLimit): Promise<PasswordAttemptReservation> {
    const current = this.windows.get(accountKey)
    const next = !current || current.startedAt <= nowSeconds - limit.windowSeconds
      ? { count: 1, startedAt: nowSeconds }
      : { count: Math.min(current.count + 1, limit.maxAttempts + 2), startedAt: current.startedAt }
    this.windows.set(accountKey, next)
    return {
      allowed: next.count <= limit.maxAttempts,
      isFirstRefusal: next.count === limit.maxAttempts + 1,
      windowStartedAt: next.startedAt,
    }
  }

  async clear(accountKey: string): Promise<void> {
    this.windows.delete(accountKey)
  }

  async deleteExpired(windowStartedAtOrBefore: number): Promise<number> {
    this.lastDeleteCutoff = windowStartedAtOrBefore
    return 0
  }
}

describe('PasswordAttemptGuard', () => {
  let nowSeconds: number
  let repository: InMemoryPasswordAttemptRepository
  let guard: PasswordAttemptGuard

  beforeEach(() => {
    nowSeconds = START_SECONDS
    repository = new InMemoryPasswordAttemptRepository()
    guard = new PasswordAttemptGuard({ repository, clock: { now: () => nowSeconds * 1000, nowSeconds: () => nowSeconds } })
  })

  async function reserveTimes(count: number, email = EMAIL): Promise<void> {
    for (let attempt = 0; attempt < count; attempt++) await guard.reserve(email)
  }

  describe('reserve', () => {
    it('allows exactly PASSWORD_ATTEMPT_LIMIT.maxAttempts attempts per window', async () => {
      await reserveTimes(PASSWORD_ATTEMPT_LIMIT.maxAttempts - 1)

      const last = await guard.reserve(EMAIL)

      expect(last).toEqual({ allowed: true })
    })

    it('a refusal reports the seconds left until the window opened at the first attempt elapses', async () => {
      await reserveTimes(PASSWORD_ATTEMPT_LIMIT.maxAttempts)
      nowSeconds += 120

      const refused = await guard.reserve(EMAIL)

      expect(refused).toEqual({ allowed: false, retryAfterSeconds: PASSWORD_ATTEMPT_LIMIT.windowSeconds - 120, isFirstRefusal: true })
    })

    it('marks only the first refusal of a window', async () => {
      await reserveTimes(PASSWORD_ATTEMPT_LIMIT.maxAttempts + 1)

      const second = await guard.reserve(EMAIL)

      expect(second).toMatchObject({ allowed: false, isFirstRefusal: false })
    })

    it('keys the window on the normalized address, so case and padding share one window', async () => {
      await reserveTimes(PASSWORD_ATTEMPT_LIMIT.maxAttempts, '  ADA@Example.COM ')

      const refused = await guard.reserve(EMAIL)

      expect(refused.allowed).toBe(false)
      expect(repository.windows.size).toBe(1)
    })

    it('stores a SHA-256 hex digest as the key, never the address', async () => {
      const reservation = await guard.reserve(EMAIL)

      const [key] = [...repository.windows.keys()]
      expect(reservation).toEqual({ allowed: true })
      expect(key).toMatch(/^[0-9a-f]{64}$/)
      expect(key).not.toContain('example')
    })
  })

  describe('clear', () => {
    it('reopens a full window for the normalized address', async () => {
      await reserveTimes(PASSWORD_ATTEMPT_LIMIT.maxAttempts + 1)
      await guard.clear('ADA@example.com')

      const next = await guard.reserve(EMAIL)

      expect(next).toEqual({ allowed: true })
    })
  })

  describe('pruneExpired', () => {
    it('cuts off at one window length before now', async () => {
      const deleted = await guard.pruneExpired()

      expect(deleted).toBe(0)
      expect(repository.lastDeleteCutoff).toBe(START_SECONDS - PASSWORD_ATTEMPT_LIMIT.windowSeconds)
    })
  })
})
