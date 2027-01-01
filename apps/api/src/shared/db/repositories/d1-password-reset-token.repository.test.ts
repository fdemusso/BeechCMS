// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from 'vitest'
import { D1PasswordResetTokenRepository } from './d1-password-reset-token.repository'

import type { IIdGenerator } from '@beechcms/core'

const NOW = Math.floor(Date.now() / 1000)
const fixedIdGen: IIdGenerator = { uuid: () => 'prt-1', isValid: (v: unknown): v is string => true }

function makeMockDb(opts: { firstResult?: unknown; runChanges?: number } = {}) {
  const { firstResult = null, runChanges = 1 } = opts
  const runMock = vi.fn().mockResolvedValue({ success: true, meta: { changes: runChanges } })
  const firstMock = vi.fn().mockResolvedValue(firstResult)
  const bindMock = vi.fn<(...args: any[]) => any>(() => ({ first: firstMock, run: runMock }))
  const prepareMock = vi.fn<(...args: any[]) => any>(() => ({ bind: bindMock }))
  return { db: { prepare: prepareMock } as any, prepareMock, bindMock, runMock }
}

describe('D1PasswordResetTokenRepository', () => {
  describe('create', () => {
    it('calls INSERT INTO password_reset_tokens', async () => {
      const { db, prepareMock } = makeMockDb()
      await new D1PasswordResetTokenRepository(db, fixedIdGen).create({
        userId: 'u1', tokenHash: 'h', expiresAt: NOW + 1800,
      })
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO password_reset_tokens'))
    })

    it('binds id, userId, tokenHash, and expiresAt in the correct order', async () => {
      const { db, bindMock } = makeMockDb()
      await new D1PasswordResetTokenRepository(db, fixedIdGen).create({
        userId: 'u1', tokenHash: 'h', expiresAt: NOW + 1800,
      })
      expect(bindMock).toHaveBeenCalledWith('prt-1', 'u1', 'h', NOW + 1800)
    })
  })

  describe('findValidByHashWithEmail', () => {
    it('returns a ValidatedResetToken with the userId and email from the JOIN', async () => {
      const row = { id: 'prt-1', user_id: 'u1', email: 'user@test.com' }
      const { db } = makeMockDb({ firstResult: row })
      const result = await new D1PasswordResetTokenRepository(db, fixedIdGen).findValidByHashWithEmail('h', NOW)
      expect(result).toEqual({ id: 'prt-1', userId: 'u1', email: 'user@test.com' })
    })

    it('returns null when the token is not found, expired, or already used', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1PasswordResetTokenRepository(db, fixedIdGen).findValidByHashWithEmail('bad-hash', NOW)).toBeNull()
    })

    it('passes tokenHash and nowTimestamp as bound values', async () => {
      const { db, bindMock } = makeMockDb()
      await new D1PasswordResetTokenRepository(db, fixedIdGen).findValidByHashWithEmail('my-hash', NOW)
      expect(bindMock).toHaveBeenCalledWith('my-hash', NOW)
    })
  })

  describe('redeem', () => {
    const input = { tokenId: 'prt-1', userId: 'u1', newPasswordHash: 'new-hash', nowTimestamp: NOW }

    function makeBatchDb(burnChanges: number) {
      const bindMock = vi.fn<(...args: any[]) => any>((...args) => ({ args }))
      const prepareMock = vi.fn<(...args: any[]) => any>(() => ({ bind: bindMock }))
      const batchMock = vi.fn().mockResolvedValue([
        { meta: { changes: 1 } },
        { meta: { changes: 2 } },
        { meta: { changes: 0 } },
        { meta: { changes: burnChanges } },
      ])
      return { db: { prepare: prepareMock, batch: batchMock } as any, batchMock }
    }

    it('sends password update, session revoke, email change drop and token burn in one batch', async () => {
      const { db, batchMock } = makeBatchDb(1)
      await new D1PasswordResetTokenRepository(db, fixedIdGen).redeem(input)
      expect(batchMock).toHaveBeenCalledTimes(1)
      expect(batchMock.mock.calls[0]![0]).toHaveLength(4)
    })

    it('returns true when this call burned the token', async () => {
      const { db } = makeBatchDb(1)
      expect(await new D1PasswordResetTokenRepository(db, fixedIdGen).redeem(input)).toBe(true)
    })

    it('returns false when the token was already redeemed', async () => {
      const { db } = makeBatchDb(0)
      expect(await new D1PasswordResetTokenRepository(db, fixedIdGen).redeem(input)).toBe(false)
    })
  })

  describe('invalidatePending', () => {
    it('calls UPDATE password_reset_tokens and includes the userId in the bound values', async () => {
      const { db, prepareMock, bindMock } = makeMockDb()
      await new D1PasswordResetTokenRepository(db, fixedIdGen).invalidatePending('u1', NOW)
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('UPDATE password_reset_tokens'))
      expect((bindMock.mock.calls[0] as unknown[]).includes('u1')).toBe(true)
    })
  })
})
