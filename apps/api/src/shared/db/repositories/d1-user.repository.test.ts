// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, it, expect, vi } from 'vitest'
import { D1UserRepository } from './d1-user.repository'
import { D1TestDatabase } from '../../../../test/helpers/d1-test-database'
import { seedTestUsers } from '../../../../test/helpers/seed-fixtures'

const USER_ROW = {
  id: 'u1',
  email: 'test@test.com',
  name: 'Test User',
  password_hash: 'hash-abc',
  avatar_url: null,
  notification_prefs: '{}',
  language: 'it',
  is_active: 1,
}

function makeMockDb(opts: {
  firstResult?: unknown
  runChanges?: number
  allResults?: unknown[]
} = {}) {
  const { firstResult = null, runChanges = 1, allResults = [] } = opts
  const runMock = vi.fn().mockResolvedValue({ success: true, meta: { changes: runChanges } })
  const firstMock = vi.fn().mockResolvedValue(firstResult)
  const allMock = vi.fn().mockResolvedValue({ results: allResults })
  const bindMock = vi.fn<(...args: any[]) => any>(() => ({ first: firstMock, all: allMock, run: runMock }))
  // prepare() may be called without bind() for countAll/listAccounts (which call .first()/.all() directly)
  const prepareMock = vi.fn<(...args: any[]) => any>(() => ({ bind: bindMock, first: firstMock, run: runMock, all: allMock }))
  return { db: { prepare: prepareMock } as any, prepareMock, bindMock, runMock, firstMock }
}

describe('D1UserRepository', () => {
  describe('countAll', () => {
    it('returns the count value from the database', async () => {
      const { db, firstMock } = makeMockDb()
      firstMock.mockResolvedValue({ count: 5 })
      expect(await new D1UserRepository(db).countAll()).toBe(5)
    })

    it('returns 0 when the query returns null', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1UserRepository(db).countAll()).toBe(0)
    })
  })

  describe('findByEmail', () => {
    it('returns a UserRecord with camelCase keys mapped from the snake_case row', async () => {
      const { db } = makeMockDb({ firstResult: USER_ROW })
      const result = await new D1UserRepository(db).findByEmail('test@test.com')
      expect(result).toEqual({
        id: 'u1',
        email: 'test@test.com',
        name: 'Test User',
        passwordHash: 'hash-abc',
        avatarUrl: null,
        notificationPreferences: '{}',
        language: 'it',
        isActive: true,
      })
    })

    it('returns null when no user is found', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1UserRepository(db).findByEmail('nobody@test.com')).toBeNull()
    })
  })

  describe('findById', () => {
    it('returns a mapped UserRecord when found', async () => {
      const { db } = makeMockDb({ firstResult: USER_ROW })
      const result = await new D1UserRepository(db).findById('u1')
      expect(result?.id).toBe('u1')
      expect(result?.passwordHash).toBe('hash-abc')
    })

    it('returns null when the user is not found', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1UserRepository(db).findById('unknown')).toBeNull()
    })
  })

  describe('create', () => {
    it('calls prepare with an INSERT INTO users statement', async () => {
      const { db, prepareMock } = makeMockDb()
      await new D1UserRepository(db).create({
        id: 'u1', email: 'a@b.com', passwordHash: 'hash', name: 'Test', surname: null,
      })
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO users'))
    })

    it('binds id, email, passwordHash, name, surname in the correct order', async () => {
      const { db, bindMock } = makeMockDb()
      await new D1UserRepository(db).create({
        id: 'u1', email: 'a@b.com', passwordHash: 'hash', name: 'Test', surname: null,
      })
      expect(bindMock).toHaveBeenCalledWith('u1', 'a@b.com', 'hash', 'Test', null)
    })
  })

  describe('createInitialAdmin', () => {
    const roleGrant = { id: 'ura1', roleId: 'role1', scope: '*' }

    it('returns true and batches the setup_completed + users + role grant inserts', async () => {
      const batchMock = vi.fn().mockResolvedValue([])
      const { db, prepareMock, bindMock } = makeMockDb()
      ;(db as any).batch = batchMock
      const created = await new D1UserRepository(db).createInitialAdmin({
        id: 'u1', email: 'a@b.com', passwordHash: 'hash', name: 'Test', surname: null,
      }, roleGrant)
      expect(created).toBe(true)
      expect(batchMock).toHaveBeenCalledTimes(1)
      expect(batchMock.mock.calls[0][0]).toHaveLength(3)
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO setup_completed'))
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO user_role_assignments'))
      expect(bindMock).toHaveBeenCalledWith('u1', 'a@b.com', 'hash', 'Test', null)
      expect(bindMock).toHaveBeenCalledWith('ura1', 'u1', 'role1', '*')
    })

    it('returns false when the setup_completed insert violates its unique constraint', async () => {
      const batchMock = vi.fn().mockRejectedValue(new Error('D1_ERROR: UNIQUE constraint failed: setup_completed.id'))
      const { db } = makeMockDb()
      ;(db as any).batch = batchMock
      const created = await new D1UserRepository(db).createInitialAdmin({
        id: 'u1', email: 'a@b.com', passwordHash: 'hash', name: 'Test', surname: null,
      }, roleGrant)
      expect(created).toBe(false)
    })

    it('rethrows unrelated errors instead of masking them as setup-already-done', async () => {
      const batchMock = vi.fn().mockRejectedValue(new Error('D1_ERROR: database is locked'))
      const { db } = makeMockDb()
      ;(db as any).batch = batchMock
      await expect(
        new D1UserRepository(db).createInitialAdmin({
          id: 'u1', email: 'a@b.com', passwordHash: 'hash', name: 'Test', surname: null,
        }, roleGrant),
      ).rejects.toThrow('database is locked')
    })

    it('safely handles user input with reserved prototype property names (e.g. constructor, toString)', async () => {
      const batchMock = vi.fn().mockResolvedValue([])
      const { db } = makeMockDb()
      ;(db as any).batch = batchMock
      const userInput = Object.create(null)
      userInput.id = 'u1'
      userInput.email = 'a@b.com'
      userInput.passwordHash = 'hash'
      userInput.name = 'Test'
      userInput.surname = null
      userInput.constructor = 'proto-bypass-attempt'

      const created = await new D1UserRepository(db).createInitialAdmin(userInput, roleGrant)
      expect(created).toBe(true)
      expect(Object.hasOwn(userInput, 'constructor')).toBe(true)
    })
  })

  describe('updateProfile', () => {
    it('does nothing when no fields are provided', async () => {
      const { db, prepareMock } = makeMockDb()
      await new D1UserRepository(db).updateProfile('u1', {})
      expect(prepareMock).not.toHaveBeenCalled()
    })

    it('generates a SET clause containing only the provided field', async () => {
      const { db, prepareMock } = makeMockDb()
      await new D1UserRepository(db).updateProfile('u1', { name: 'New Name' })
      const sql: string = prepareMock.mock.calls[0][0]
      expect(sql).toContain('SET name = ?')
      expect(sql).not.toContain('surname = ?')
    })

    it('includes both fields when both name and surname are provided', async () => {
      const { db, prepareMock } = makeMockDb()
      await new D1UserRepository(db).updateProfile('u1', { name: 'N', surname: 'S' })
      const sql: string = prepareMock.mock.calls[0][0]
      expect(sql).toContain('name = ?')
      expect(sql).toContain('surname = ?')
    })
  })

  describe('updatePasswordHash', () => {
    it('calls UPDATE users SET password_hash', async () => {
      const { db, prepareMock } = makeMockDb()
      await new D1UserRepository(db).updatePasswordHash('u1', 'new-hash')
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('password_hash'))
    })
  })

  describe('updateAvatarUrl', () => {
    it('calls UPDATE users SET avatar_url', async () => {
      const { db, prepareMock } = makeMockDb()
      await new D1UserRepository(db).updateAvatarUrl('u1', 'https://cdn.example.com/avatar.jpg')
      expect(prepareMock).toHaveBeenCalledWith(expect.stringContaining('avatar_url'))
    })
  })

  describe('emailBelongsToAnotherUser', () => {
    it('returns true when another user row is found with that email', async () => {
      const { db } = makeMockDb({ firstResult: { id: 'other-user' } })
      expect(await new D1UserRepository(db).emailBelongsToAnotherUser('taken@test.com', 'current')).toBe(true)
    })

    it('returns false when no other user owns the email', async () => {
      const { db } = makeMockDb({ firstResult: null })
      expect(await new D1UserRepository(db).emailBelongsToAnotherUser('free@test.com', 'current')).toBe(false)
    })
  })

  describe('listAccounts', () => {
    it('maps rows to AccountSummary carrying no passwordHash key and reflecting is_active', async () => {
      const { db } = makeMockDb({
        allResults: [
          { id: 'u1', email: 'a@b.com', name: 'A', surname: null, is_active: 1, created_at: 100 },
          { id: 'u2', email: 'c@d.com', name: null, surname: null, is_active: 0, created_at: 200 },
        ],
      })
      const accounts = await new D1UserRepository(db).listAccounts({ limit: 10, offset: 0 })

      expect(accounts).toEqual([
        { id: 'u1', email: 'a@b.com', name: 'A', surname: null, isActive: true, createdAt: 100 },
        { id: 'u2', email: 'c@d.com', name: null, surname: null, isActive: false, createdAt: 200 },
      ])
      for (const account of accounts) {
        expect(Object.hasOwn(account, 'passwordHash')).toBe(false)
      }
    })

    it('binds the requested page into the statement', async () => {
      const { db, bindMock } = makeMockDb({ allResults: [] })

      await new D1UserRepository(db).listAccounts({ limit: 5, offset: 10 })

      expect(bindMock).toHaveBeenCalledWith(5, 10)
    })
  })

  describe('findAccountById', () => {
    it('maps the row to an AccountSummary carrying no passwordHash key', async () => {
      const { db, bindMock } = makeMockDb({
        firstResult: { id: 'u1', email: 'a@b.com', name: 'A', surname: null, is_active: 0, created_at: 100 },
      })

      const account = await new D1UserRepository(db).findAccountById('u1')

      expect(account).toEqual({ id: 'u1', email: 'a@b.com', name: 'A', surname: null, isActive: false, createdAt: 100 })
      expect(Object.hasOwn(account!, 'passwordHash')).toBe(false)
      expect(bindMock).toHaveBeenCalledWith('u1')
    })

    it('returns null for an unknown id', async () => {
      const { db } = makeMockDb({ firstResult: null })

      expect(await new D1UserRepository(db).findAccountById('missing')).toBeNull()
    })
  })

  describe('setActive', () => {
    it('flips the column and reports applied when a row changed', async () => {
      const { db, bindMock } = makeMockDb({ runChanges: 1 })
      const result = await new D1UserRepository(db).setActive('u1', false)
      expect(result).toBe('applied')
      expect(bindMock).toHaveBeenCalledWith('u1')
    })

    it('reports not-found for an unknown id', async () => {
      const { db } = makeMockDb({ runChanges: 0, firstResult: null })
      expect(await new D1UserRepository(db).setActive('unknown', true)).toBe('not-found')
    })

    it('reports last-global-admin when the guarded update changed nothing for an existing account', async () => {
      const { db } = makeMockDb({ runChanges: 0, firstResult: { id: 'u1' } })
      expect(await new D1UserRepository(db).setActive('u1', false)).toBe('last-global-admin')
    })
  })

  describe('findUiPreferences', () => {
    it('selects ui_prefs by id and returns the stored string', async () => {
      const { db, prepareMock, bindMock } = makeMockDb({ firstResult: { ui_prefs: '{"palettePins":["nav:/content"]}' } })

      const stored = await new D1UserRepository(db).findUiPreferences('u1')

      expect(stored).toBe('{"palettePins":["nav:/content"]}')
      expect(prepareMock.mock.calls[0][0]).toContain('SELECT ui_prefs FROM users WHERE id = ?')
      expect(bindMock).toHaveBeenCalledWith('u1')
    })

    it('returns null when no row matches', async () => {
      const { db } = makeMockDb({ firstResult: null })

      const stored = await new D1UserRepository(db).findUiPreferences('missing')

      expect(stored).toBeNull()
    })
  })

  describe('updateUiPreferences', () => {
    it('binds (json, userId) to an UPDATE users SET ui_prefs statement and returns true when one row changed', async () => {
      const { db, prepareMock, bindMock } = makeMockDb({ runChanges: 1 })

      const written = await new D1UserRepository(db).updateUiPreferences('u1', '{"palettePins":[]}')

      expect(written).toBe(true)
      expect(prepareMock.mock.calls[0][0]).toContain('UPDATE users SET ui_prefs = ?')
      expect(bindMock).toHaveBeenCalledWith('{"palettePins":[]}', 'u1')
    })

    it('returns false when no row changed', async () => {
      const { db } = makeMockDb({ runChanges: 0 })

      const written = await new D1UserRepository(db).updateUiPreferences('missing', '{"palettePins":[]}')

      expect(written).toBe(false)
    })
  })
})

describe('D1UserRepository.changePasswordAndRevokeSessions (D1TestDatabase)', () => {
  const USER_ID = 'user_pw_a'
  const OTHER_USER_ID = 'user_pw_b'
  const NOW = 1_700_000_000
  const EXPIRY = NOW + 86_400
  let db: D1TestDatabase
  let repository: D1UserRepository

  beforeEach(async () => {
    db = new D1TestDatabase()
    repository = new D1UserRepository(db)
    await seedTestUsers(db, [
      { id: USER_ID, email: 'pw-a@beechcms.io', password_hash: 'old-hash', grantSuperAdmin: false },
      { id: OTHER_USER_ID, email: 'pw-b@beechcms.io', password_hash: 'x', grantSuperAdmin: false },
    ])
    const insert = 'INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
    await db.prepare(insert).bind('rt_current', USER_ID, 'hash_current', EXPIRY, NOW).run()
    await db.prepare(insert).bind('rt_other', USER_ID, 'hash_other', EXPIRY, NOW).run()
    await db.prepare(insert).bind('rt_foreign', OTHER_USER_ID, 'hash_foreign', EXPIRY, NOW).run()
  })

  async function revokedSessionIds(): Promise<string[]> {
    const { results } = await db
      .prepare('SELECT id FROM refresh_tokens WHERE revoked_at IS NOT NULL ORDER BY id')
      .all<{ id: string }>()
    return results.map((row) => row.id)
  }

  it('stores the hash and revokes the other sessions of the user, keeping the given one', async () => {
    await repository.changePasswordAndRevokeSessions(USER_ID, 'new-hash', NOW, 'hash_current')

    const user = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(USER_ID).first<{ password_hash: string }>()
    expect(user?.password_hash).toBe('new-hash')
    expect(await revokedSessionIds()).toEqual(['rt_other'])
  })

  it('revokes every session of the user when no session is kept', async () => {
    await repository.changePasswordAndRevokeSessions(USER_ID, 'new-hash', NOW, null)

    expect(await revokedSessionIds()).toEqual(['rt_current', 'rt_other'])
  })
})
