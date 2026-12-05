// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, it, expect, vi } from 'vitest'
import { D1SessionRepository } from './d1-session.repository'
import { FixedClock } from '@beechcms/testing'
import { D1TestDatabase } from '../../../../test/helpers/d1-test-database'
import { seedTestUsers } from '../../../../test/helpers/seed-fixtures'

const FIXED_NOW_MS = 1700000000_000
const NOW = Math.floor(FIXED_NOW_MS / 1000)
const FUTURE = NOW + 7 * 24 * 3600
const clock = new FixedClock(FIXED_NOW_MS)

function makeMockDb(opts: {
  firstResult?: unknown
  runChanges?: number
  allResults?: unknown[]
} = {}) {
  const { firstResult = null, runChanges = 1, allResults = [] } = opts
  const runMock = vi.fn().mockResolvedValue({ success: true, meta: { changes: runChanges } })
  const firstMock = vi.fn().mockResolvedValue(firstResult)
  const allMock = vi.fn().mockResolvedValue({ results: allResults })
  const bindMock = vi.fn(() => ({ first: firstMock, all: allMock, run: runMock }))
  const prepareMock = vi.fn(() => ({ bind: bindMock }))
  return { db: { prepare: prepareMock } as any, prepareMock, bindMock, runMock, firstMock, allMock }
}

describe('D1SessionRepository', () => {
  describe('saveRefreshToken', () => {
    it('calls INSERT INTO refresh_tokens with the correct bound values', async () => {
      const { db, prepareMock, bindMock } = makeMockDb()
      await new D1SessionRepository(db, clock).saveRefreshToken({
        id: 'rt-1', userId: 'u1', tokenHash: 'h', expiresAt: FUTURE,
      })
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO refresh_tokens'))
      expect(bindMock).toHaveBeenCalledWith('rt-1', 'u1', 'h', FUTURE, NOW, null)
    })
  })

  describe('findActiveByHash', () => {
    it('returns a RefreshTokenRecord with camelCase keys mapped from the snake_case row', async () => {
      const row = {
        id: 'rt-1', user_id: 'u1', token_hash: 'h',
        expires_at: FUTURE, created_at: NOW, revoked_at: null, confirmed_until: null,
      }
      const { db } = makeMockDb({ firstResult: row })
      const result = await new D1SessionRepository(db, clock).findActiveByHash('h', NOW)
      expect(result).toEqual({
        id: 'rt-1', userId: 'u1', tokenHash: 'h',
        expiresAt: FUTURE, createdAt: NOW, revokedAt: null, confirmedUntil: null,
      })
    })

    it('returns null when no active token is found', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1SessionRepository(db, clock).findActiveByHash('missing', NOW)).toBeNull()
    })

    it('passes tokenHash and nowTimestamp as bound values', async () => {
      const { db, bindMock } = makeMockDb()
      await new D1SessionRepository(db, clock).findActiveByHash('my-hash', NOW)
      expect(bindMock).toHaveBeenCalledWith('my-hash', NOW)
    })
  })

  describe('revokeByHash', () => {
    it('returns true when one row is updated (changes = 1)', async () => {
      const { db } = makeMockDb({ runChanges: 1 })
      expect(await new D1SessionRepository(db, clock).revokeByHash('h', NOW)).toBe(true)
    })

    it('returns false when no row is updated (token already revoked or not found)', async () => {
      const { db } = makeMockDb({ runChanges: 0 })
      expect(await new D1SessionRepository(db, clock).revokeByHash('h', NOW)).toBe(false)
    })
  })

  describe('revokeAllForUser', () => {
    it('calls UPDATE refresh_tokens and includes the userId in the bound values', async () => {
      const { db, prepareMock, bindMock } = makeMockDb()
      await new D1SessionRepository(db, clock).revokeAllForUser('u1', NOW)
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('UPDATE refresh_tokens'))
      expect((bindMock.mock.calls[0] as unknown[]).includes('u1')).toBe(true)
    })
  })

  describe('listActiveForUser', () => {
    it('returns mapped ActiveSessionSummary objects in the original order', async () => {
      const rows = [
        { id: 's1', created_at: NOW - 100, expires_at: FUTURE },
        { id: 's2', created_at: NOW - 200, expires_at: FUTURE },
      ]
      const { db } = makeMockDb({ allResults: rows })
      const sessions = await new D1SessionRepository(db, clock).listActiveForUser('u1', NOW, 20)
      expect(sessions).toHaveLength(2)
      expect(sessions[0]).toEqual({ id: 's1', createdAt: NOW - 100, expiresAt: FUTURE })
      expect(sessions[1]).toEqual({ id: 's2', createdAt: NOW - 200, expiresAt: FUTURE })
    })

    it('returns an empty array when no active sessions exist', async () => {
      const { db } = makeMockDb({ allResults: [] })
      expect(await new D1SessionRepository(db, clock).listActiveForUser('u1', NOW, 20)).toEqual([])
    })
  })

  describe('revokeById', () => {
    it('returns true when the session is revoked (changes = 1)', async () => {
      const { db } = makeMockDb({ runChanges: 1 })
      expect(await new D1SessionRepository(db, clock).revokeById('s1', 'u1', NOW)).toBe(true)
    })

    it('returns false when the session is not found or belongs to another user (changes = 0)', async () => {
      const { db } = makeMockDb({ runChanges: 0 })
      expect(await new D1SessionRepository(db, clock).revokeById('s1', 'other-user', NOW)).toBe(false)
    })

    it('binds both sessionId and userId to prevent cross-user revocation', async () => {
      const { db, bindMock } = makeMockDb({ runChanges: 1 })
      await new D1SessionRepository(db, clock).revokeById('my-session', 'my-user', NOW)
      const args = bindMock.mock.calls[0] as unknown[]
      expect(args).toContain('my-session')
      expect(args).toContain('my-user')
    })
  })
})

describe('D1SessionRepository confirmation window (D1TestDatabase)', () => {
  const OWNER_ID = 'user_window_a'
  const OTHER_ID = 'user_window_b'
  const WINDOW_END = NOW + 300
  let db: D1TestDatabase
  let repository: D1SessionRepository

  beforeEach(async () => {
    db = new D1TestDatabase()
    repository = new D1SessionRepository(db, clock)
    await seedTestUsers(db, [
      { id: OWNER_ID, email: 'window-a@beechcms.io', password_hash: 'x', grantSuperAdmin: false },
      { id: OTHER_ID, email: 'window-b@beechcms.io', password_hash: 'x', grantSuperAdmin: false },
    ])
  })

  async function windowOf(sessionId: string): Promise<number | null | undefined> {
    const row = await db
      .prepare('SELECT confirmed_until FROM refresh_tokens WHERE id = ?')
      .bind(sessionId)
      .first<{ confirmed_until: number | null }>()
    return row?.confirmed_until
  }

  async function saveSessions(): Promise<void> {
    await repository.saveRefreshToken({ id: 'rt_a', userId: OWNER_ID, tokenHash: 'hash_a', expiresAt: FUTURE })
    await repository.saveRefreshToken({ id: 'rt_revoked', userId: OWNER_ID, tokenHash: 'hash_revoked', expiresAt: FUTURE })
    await repository.revokeById('rt_revoked', OWNER_ID, NOW)
    await repository.saveRefreshToken({ id: 'rt_expired', userId: OWNER_ID, tokenHash: 'hash_expired', expiresAt: NOW - 1 })
  }

  it('saveRefreshToken with confirmedUntil round-trips through findActiveByHash', async () => {
    await repository.saveRefreshToken({ id: 'rt_a', userId: OWNER_ID, tokenHash: 'hash_a', expiresAt: FUTURE, confirmedUntil: WINDOW_END })

    const found = await repository.findActiveByHash('hash_a', NOW)

    expect(found?.confirmedUntil).toBe(WINDOW_END)
  })

  it('findActiveById returns the session for its owner', async () => {
    await saveSessions()

    const found = await repository.findActiveById('rt_a', OWNER_ID, NOW)

    expect(found?.id).toBe('rt_a')
  })

  it.each([
    ['another user id', 'rt_a', OTHER_ID],
    ['a revoked row', 'rt_revoked', OWNER_ID],
    ['an expired row', 'rt_expired', OWNER_ID],
  ])('findActiveById returns null for %s', async (_label, sessionId, userId) => {
    await saveSessions()

    const found = await repository.findActiveById(sessionId, userId, NOW)

    expect(found).toBeNull()
  })

  it('openConfirmationWindow sets confirmed_until on an active own session and returns true', async () => {
    await saveSessions()

    const opened = await repository.openConfirmationWindow('rt_a', OWNER_ID, WINDOW_END, NOW)

    expect(opened).toBe(true)
    expect(await windowOf('rt_a')).toBe(WINDOW_END)
  })

  it.each([
    ['a revoked session', 'rt_revoked', OWNER_ID],
    ['another user session', 'rt_a', OTHER_ID],
  ])('openConfirmationWindow for %s returns false and changes no row', async (_label, sessionId, userId) => {
    await saveSessions()

    const opened = await repository.openConfirmationWindow(sessionId, userId, WINDOW_END, NOW)

    expect(opened).toBe(false)
    expect(await windowOf(sessionId)).toBeNull()
  })
})
