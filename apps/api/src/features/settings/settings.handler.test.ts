// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { Hono } from 'hono'
import { LOGIN_PASSWORD_MAX_LENGTH } from '@beechcms/core'
import { settingsApp } from './settings.handler'
import { PASSWORDS_REQUIRED_MESSAGE } from './settings.schema'

// ---------------------------------------------------------------------------
// Helpers and Mocks
// ---------------------------------------------------------------------------

function buildApp(mocks: any = {}) {
  const app = new Hono<any>()
  app.use('*', async (c, next) => {
    c.set('siteSettingsRepository', mocks.siteSettingsRepository ?? {
      getAll: vi.fn().mockResolvedValue({
        siteTitle: 'Beech CMS',
        defaultLanguage: 'en',
        timezone: 'Europe/Rome',
        currency: 'EUR',
        companyName: 'Flavio Corp',
        companyWebsite: 'https://flavio.corp',
        companyAbbreviation: 'FC',
      }),
      setMany: vi.fn().mockResolvedValue(undefined),
    })

    c.set('userRepository', mocks.userRepository ?? {
      findById: vi.fn().mockResolvedValue({
        id: 'u1',
        email: 'test@beechcms.com',
        name: 'Test',
        surname: 'User',
        passwordHash: 'hashed-pwd',
        avatarUrl: null,
        notificationPreferences: JSON.stringify({
          contentCreate: true,
          contentUpdate: false,
          contentDelete: true,
          mediaUpload: true,
        }),
      }),
      emailBelongsToAnotherUser: vi.fn().mockResolvedValue(false),
      updateProfile: vi.fn().mockResolvedValue(undefined),
      changePasswordAndRevokeSessions: vi.fn().mockResolvedValue(undefined),
      updateAvatarUrl: vi.fn().mockResolvedValue(undefined),
      updateNotificationPreferences: vi.fn().mockResolvedValue(undefined),
    })

    c.set('sessionRepository', mocks.sessionRepository ?? {
      listActiveForUser: vi.fn().mockResolvedValue([
        { id: 'sess-1', createdAt: 1900000000, expiresAt: 2000000000 },
      ]),
      revokeById: vi.fn().mockResolvedValue(true),
      findActiveById: vi.fn().mockResolvedValue({ id: 'sess-1', tokenHash: 'hash-sess-1', confirmedUntil: null }),
    })

    c.set('rateLimiters', mocks.rateLimiters ?? { getLimiter: () => ({ checkLimit: async () => ({ isAllowed: true }) }) })

    c.set('mfaService', mocks.mfaService ?? {
      getStatus: vi.fn().mockResolvedValue('none'),
    })

    c.set('passwordAttemptGuard', {
      reserve: vi.fn().mockResolvedValue({ allowed: true }),
      clear: vi.fn().mockResolvedValue(undefined),
    })

    c.set('activityLogRepository', mocks.activityLogRepository ?? {
      list: vi.fn().mockResolvedValue([
        {
          id: 'log-1',
          action: 'create',
          entityType: 'post',
          entityId: 'post-1',
          entitySlug: 'first-post',
          details: { ip: '127.0.0.1' },
          createdAt: 1700000000,
        },
      ]),
    })

    c.set('mediaRepository', mocks.mediaRepository ?? {
      count: vi.fn().mockResolvedValue(5),
      list: vi.fn().mockResolvedValue({
        items: [
          { key: 'media/img1.png', size: 1024 },
          { key: 'media/img2.png', size: 2048 },
        ],
      }),
    })

    c.set('systemStatsRepository', mocks.systemStatsRepository ?? {
      getStorageUsage: vi.fn().mockResolvedValue(3072),
    })

    c.set('seedRegistry', mocks.seedRegistry ?? {
      all: vi.fn().mockReturnValue([{ slug: 'posts' }]),
    })

    c.set('mediaUsageRepository', mocks.mediaUsageRepository ?? {
      scan: vi.fn().mockResolvedValue({ references: new Map([['media/img1.png', []]]) }),
    })

    c.set('hashProvider', mocks.hashProvider ?? {
      verify: vi.fn().mockResolvedValue(true),
      hash: vi.fn().mockResolvedValue('new-hashed-pwd'),
    })

    c.set('clock', mocks.clock ?? { now: () => 1700000000000, nowSeconds: () => 1700000000 })
    c.set('jwtPayload', mocks.jwtPayload ?? { sub: 'u1', sid: 'sess-1' })
    c.set('effectivePermissions', mocks.effectivePermissions ?? {
      global: new Set(['content:read']),
      byScope: new Map(),
    })

    c.env = mocks.env ?? {
      DATE_FORMAT: 'YYYY-MM-DD',
      EMAIL_PROVIDER: 'smtp',
      SMTP_HOST: 'localhost',
    }

    await next()
  })

  app.route('/', settingsApp)
  return app
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Settings Handler', () => {
  describe('GET /', () => {
    it('returns site settings configuration', async () => {
      const app = buildApp()
      const res = await app.request('/')
      expect(res.status).toBe(200)
      const body = await res.json() as any
      expect(body.siteTitle).toBe('Beech CMS')
      expect(body.company.name).toBe('Flavio Corp')
      expect(body.dateFormat).toBe('YYYY-MM-DD')
      expect(body.features.email).toBe(true)
    })
  })

  describe('PUT /', () => {
    it('returns 400 for invalid JSON', async () => {
      const app = buildApp()
      const res = await app.request('/', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: 'not-json',
      })
      expect(res.status).toBe(400)
      const body = await res.json() as any
      expect(body.error).toBe('Invalid JSON body')
    })

    it('returns 400 for invalid default language', async () => {
      const app = buildApp()
      const res = await app.request('/', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultLanguage: 'fr' }),
      })
      expect(res.status).toBe(400)
      const body = await res.json() as any
      expect(body.detail).toContain('Invalid default language')
    })

    it('answers a defaultLocale that is not a locale code with its own problem type', async () => {
      const app = buildApp()
      const res = await app.request('/', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultLocale: 'not a locale' }),
      })
      expect(res.status).toBe(400)
      const body = await res.json() as any
      expect(body.type).toBe('settings-invalid-default-locale')
    })

    it('refuses a field of the wrong type instead of ignoring it, and writes nothing', async () => {
      const setMany = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({ siteSettingsRepository: { getAll: vi.fn().mockResolvedValue({}), setMany } })
      const res = await app.request('/', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteTitle: 5 }),
      })
      expect(res.status).toBe(400)
      expect(setMany).not.toHaveBeenCalled()
    })

    it('returns 400 for invalid company website URL', async () => {
      const app = buildApp()
      const res = await app.request('/', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company: { website: 'not-a-valid-url' } }),
      })
      expect(res.status).toBe(400)
      const body = await res.json() as any
      expect(body.detail).toContain('Invalid company website URL')
    })

    it('updates site settings and syncs company name to siteTitle if siteTitle is omitted', async () => {
      const setManySpy = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({
        siteSettingsRepository: {
          getAll: vi.fn(),
          setMany: setManySpy,
        },
      })

      const res = await app.request('/', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          defaultLanguage: 'it',
          company: {
            name: 'New Corp',
            website: 'https://newcorp.com',
            abbreviation: 'NC',
          },
        }),
      })

      expect(res.status).toBe(200)
      expect(setManySpy).toHaveBeenCalledWith({
        defaultLanguage: 'it',
        companyName: 'New Corp',
        companyWebsite: 'https://newcorp.com',
        companyAbbreviation: 'NC',
        siteTitle: 'New Corp',
      })
    })

    it('clears siteTitle with null by falling back to the stored company name', async () => {
      const setManySpy = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({
        siteSettingsRepository: {
          getAll: vi.fn().mockResolvedValue({ companyName: 'Stored Corp' }),
          setMany: setManySpy,
        },
      })

      const res = await app.request('/', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteTitle: null }),
      })

      expect(res.status).toBe(200)
      expect(setManySpy).toHaveBeenCalledWith({ siteTitle: 'Stored Corp' })
    })

    it('allows resetting company fields by passing null', async () => {
      const setManySpy = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({
        siteSettingsRepository: {
          getAll: vi.fn(),
          setMany: setManySpy,
        },
      })

      const res = await app.request('/', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company: null,
        }),
      })

      expect(res.status).toBe(200)
      expect(setManySpy).toHaveBeenCalledWith({
        companyName: null,
        companyWebsite: null,
        companyAbbreviation: null,
      })
    })
  })

  describe('GET /me', () => {
    it('returns 404 if current user is not found', async () => {
      const app = buildApp({
        userRepository: {
          findById: vi.fn().mockResolvedValue(null),
        },
      })
      const res = await app.request('/me')
      expect(res.status).toBe(404)
      const body = await res.json() as any
      expect(body.error).toBe('User not found')
    })

    it('returns current user profile and notification preferences', async () => {
      const app = buildApp()
      const res = await app.request('/me')
      expect(res.status).toBe(200)
      const body = await res.json() as any
      expect(body.email).toBe('test@beechcms.com')
      expect(body.surname).toBe('User')
      expect(body.avatarUrl).toContain('gravatar.com')
      // d=404: no Gravatar on file means initials, not the generic silhouette.
      expect(body.avatarUrl).toContain('d=404')
      expect(body.hasCustomAvatar).toBe(false)
      expect(body.notificationPrefs.contentUpdate).toBe(false)
      expect(body.manageableScopes).toEqual([])
    })

    it('emits the caller\'s serialized permissions for a seed-scoped reader', async () => {
      const app = buildApp({
        effectivePermissions: {
          global: new Set(),
          byScope: new Map([['posts', new Set(['content:read'])]]),
        },
      })
      const res = await app.request('/me')
      expect(res.status).toBe(200)
      const body = await res.json() as any
      expect(body.permissions).toEqual({ global: [], byScope: { posts: ['content:read'] } })
      expect(body.manageableScopes).toEqual([])
    })

    it('emits manageableScopes for a seed-scoped manage_users holder', async () => {
      const app = buildApp({
        effectivePermissions: {
          global: new Set(),
          byScope: new Map([['posts', new Set(['manage_users'])]]),
        },
      })
      const res = await app.request('/me')
      const body = await res.json() as any
      expect(body.manageableScopes).toEqual(['posts'])
    })

    it('emits a global manage_seeds grant in permissions.global and no isDeveloper key', async () => {
      const app = buildApp({
        userRepository: {
          findById: vi.fn().mockResolvedValue({
            id: 'u1', email: 'admin@beechcms.com', name: 'Admin', surname: 'User',
            passwordHash: 'hashed-pwd', avatarUrl: null, notificationPreferences: '{}',
          }),
        },
        effectivePermissions: { global: new Set(['manage_seeds']), byScope: new Map() },
      })
      const res = await app.request('/me')
      const body = await res.json() as any
      expect(body.permissions.global).toEqual(['manage_seeds'])
      expect(body).not.toHaveProperty('isDeveloper')
    })
  })

  describe('PUT /profile', () => {
    it('returns 400 for invalid JSON', async () => {
      const app = buildApp()
      const res = await app.request('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: 'invalid',
      })
      expect(res.status).toBe(400)
    })

    it('returns 400 for invalid email format', async () => {
      const app = buildApp()
      const res = await app.request('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'invalid-email' }),
      })
      expect(res.status).toBe(400)
      const body = await res.json() as any
      expect(body.detail).toBe('Invalid email format')
    })

    it('returns 400 if name is too long', async () => {
      const app = buildApp()
      const res = await app.request('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'A'.repeat(101) }),
      })
      expect(res.status).toBe(400)
      const body = await res.json() as any
      expect(body.detail).toContain('Name is too long')
    })

    it('returns 400 if surname is too long', async () => {
      const app = buildApp()
      const res = await app.request('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ surname: 'A'.repeat(101) }),
      })
      expect(res.status).toBe(400)
      const body = await res.json() as any
      expect(body.detail).toContain('Surname is too long')
    })

    it('returns 400 if no fields to update are provided', async () => {
      const app = buildApp()
      const res = await app.request('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      expect(res.status).toBe(400)
      const body = await res.json() as any
      expect(body.error).toBe('No fields to update')
    })

    it('returns 409 if email is already in use by another user', async () => {
      const app = buildApp({
        userRepository: {
          emailBelongsToAnotherUser: vi.fn().mockResolvedValue(true),
        },
      })
      const res = await app.request('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'taken@beechcms.com' }),
      })
      expect(res.status).toBe(409)
      const body = await res.json() as any
      expect(body.detail).toBe('Email address is already in use')
    })

    it('updates user profile successfully', async () => {
      const updateProfileSpy = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({
        sessionRepository: {
          findActiveById: vi.fn().mockResolvedValue({ id: 'sess-1', tokenHash: 'hash-sess-1', confirmedUntil: 1700000100 }),
        },
        userRepository: {
          findById: vi.fn().mockResolvedValue({ id: 'u1', email: 'test@beechcms.com', passwordHash: 'hashed-pwd' }),
          emailBelongsToAnotherUser: vi.fn().mockResolvedValue(false),
          updateProfile: updateProfileSpy,
        },
      })
      const res = await app.request('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'NewName', surname: 'NewSurname', email: 'new@beechcms.com' }),
      })
      expect(res.status).toBe(200)
      expect(updateProfileSpy).toHaveBeenCalledWith('u1', {
        name: 'NewName',
        surname: 'NewSurname',
        email: 'new@beechcms.com',
      })
    })
  })

  describe('PUT /profile with a new email', () => {
    it('answers 404 when the account no longer exists and updates nothing', async () => {
      const updateProfileSpy = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({
        userRepository: {
          findById: vi.fn().mockResolvedValue(null),
          emailBelongsToAnotherUser: vi.fn().mockResolvedValue(false),
          updateProfile: updateProfileSpy,
        },
      })

      const res = await app.request('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'new@beechcms.com', currentPassword: 'pwd' }),
      })

      expect(res.status).toBe(404)
      expect(updateProfileSpy).not.toHaveBeenCalled()
    })

    it('an oversized currentPassword is refused at validation and never verified', async () => {
      const verify = vi.fn().mockResolvedValue(true)
      const app = buildApp({ hashProvider: { verify, hash: vi.fn() } })

      const res = await app.request('/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'new@beechcms.com', currentPassword: 'x'.repeat(LOGIN_PASSWORD_MAX_LENGTH + 1) }),
      })

      expect(res.status).toBe(400)
      expect(verify).not.toHaveBeenCalled()
    })
  })

  describe('PUT /password', () => {
    // A successful change emails the owner: no test may reach a mail server.
    beforeEach(() => {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
    })
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('returns 400 if currentPassword or newPassword is missing', async () => {
      const app = buildApp()
      const res = await app.request('/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'pwd' }),
      })
      expect(res.status).toBe(400)
    })

    it('returns 400 if newPassword is too short', async () => {
      const app = buildApp()
      const res = await app.request('/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'pwd', newPassword: 'short' }),
      })
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: 'Password must be at least 8 characters long' })
    })

    it('answers a missing password with the "both required" message, not a schema message', async () => {
      const app = buildApp()
      const res = await app.request('/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: 'new-valid-pwd' }),
      })
      expect(await res.json()).toEqual({ error: 'Both currentPassword and newPassword are required' })
    })

    it('returns 400 if newPassword is too long', async () => {
      const app = buildApp()
      const res = await app.request('/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'pwd', newPassword: 'A'.repeat(129) }),
      })
      expect(res.status).toBe(400)
    })

    it('returns 400 if newPassword exceeds 72 bytes even though under 128 characters', async () => {
      const app = buildApp()
      const res = await app.request('/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'pwd', newPassword: 'A'.repeat(73) }),
      })
      expect(res.status).toBe(400)
    })

    it('returns 400 if newPassword exceeds 72 bytes due to multi-byte UTF-8 characters', async () => {
      const app = buildApp()
      const res = await app.request('/password', {
        method: 'PUT',
        // '€' is 3 bytes in UTF-8, so 25 chars = 75 bytes > 72
        body: JSON.stringify({ currentPassword: 'pwd', newPassword: '€'.repeat(25) }),
        headers: { 'Content-Type': 'application/json' },
      })
      expect(res.status).toBe(400)
    })

    it('returns 404 if user is not found', async () => {
      const app = buildApp({
        userRepository: {
          findById: vi.fn().mockResolvedValue(null),
        },
      })
      const res = await app.request('/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'pwd', newPassword: 'new-valid-pwd' }),
      })
      expect(res.status).toBe(404)
    })

    it('answers a wrong current password with 403 invalid-credentials', async () => {
      const app = buildApp({
        hashProvider: {
          verify: vi.fn().mockResolvedValue(false),
        },
      })
      const res = await app.request('/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'pwd', newPassword: 'new-valid-pwd' }),
      })
      expect(res.status).toBe(403)
      expect(await res.json()).toMatchObject({ type: 'invalid-credentials' })
    })

    it('updates password successfully if current password is correct', async () => {
      const changePasswordSpy = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({
        userRepository: {
          findById: vi.fn().mockResolvedValue({ id: 'u1', passwordHash: 'old-hash' }),
          changePasswordAndRevokeSessions: changePasswordSpy,
        },
        hashProvider: {
          verify: vi.fn().mockResolvedValue(true),
          hash: vi.fn().mockResolvedValue('new-hashed-pwd'),
        },
      })
      const res = await app.request('/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: 'pwd', newPassword: 'new-valid-pwd' }),
      })
      expect(res.status).toBe(200)
      expect(changePasswordSpy).toHaveBeenCalledWith('u1', 'new-hashed-pwd', 1700000000, 'hash-sess-1')
    })

    describe('with a dashboard session', () => {
      const OPEN_WINDOW_SESSION = { id: 'sess-1', tokenHash: 'hash-sess-1', confirmedUntil: 1700000100 }

      it('a token without a session answers 403 session-required and changes nothing', async () => {
        const changePasswordSpy = vi.fn().mockResolvedValue(undefined)
        const app = buildApp({
          jwtPayload: { sub: 'u1' },
          sessionRepository: { findActiveById: vi.fn().mockResolvedValue(null) },
          userRepository: {
            findById: vi.fn().mockResolvedValue({ id: 'u1', passwordHash: 'old-hash' }),
            changePasswordAndRevokeSessions: changePasswordSpy,
          },
        })

        const res = await app.request('/password', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword: 'pwd', newPassword: 'new-valid-pwd' }),
        })

        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ type: 'session-required' })
        expect(changePasswordSpy).not.toHaveBeenCalled()
      })

      it('an oversized currentPassword is refused at validation and never verified', async () => {
        const verify = vi.fn().mockResolvedValue(true)
        const app = buildApp({ hashProvider: { verify, hash: vi.fn() } })

        const res = await app.request('/password', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword: 'x'.repeat(LOGIN_PASSWORD_MAX_LENGTH + 1), newPassword: 'new-valid-pwd' }),
        })

        expect(res.status).toBe(400)
        expect(await res.json()).toEqual({ error: 'Password is too long' })
        expect(verify).not.toHaveBeenCalled()
      })

      it('an open window skips the password check and succeeds without currentPassword', async () => {
        const verify = vi.fn().mockResolvedValue(true)
        const changePasswordSpy = vi.fn().mockResolvedValue(undefined)
        const app = buildApp({
          jwtPayload: { sub: 'u1', sid: 'sess-1' },
          sessionRepository: { findActiveById: vi.fn().mockResolvedValue(OPEN_WINDOW_SESSION) },
          userRepository: {
            findById: vi.fn().mockResolvedValue({ id: 'u1', passwordHash: 'old-hash' }),
            changePasswordAndRevokeSessions: changePasswordSpy,
          },
          hashProvider: { verify, hash: vi.fn().mockResolvedValue('new-hashed-pwd') },
        })

        const res = await app.request('/password', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newPassword: 'new-valid-pwd' }),
        })

        expect(res.status).toBe(200)
        expect(verify).not.toHaveBeenCalled()
        expect(changePasswordSpy).toHaveBeenCalledWith('u1', 'new-hashed-pwd', 1700000000, 'hash-sess-1')
      })

      it('no window and no currentPassword answer 400 with the required-passwords message', async () => {
        const app = buildApp()

        const res = await app.request('/password', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newPassword: 'new-valid-pwd' }),
        })

        expect(res.status).toBe(400)
        expect(await res.json()).toEqual({ error: PASSWORDS_REQUIRED_MESSAGE })
      })

      it('active MFA without a window and without mfaCode answers 403 mfa-code-required and hashes nothing', async () => {
        const hash = vi.fn().mockResolvedValue('new-hashed-pwd')
        const changePasswordSpy = vi.fn().mockResolvedValue(undefined)
        const app = buildApp({
          mfaService: { getStatus: vi.fn().mockResolvedValue('active') },
          userRepository: {
            findById: vi.fn().mockResolvedValue({ id: 'u1', passwordHash: 'old-hash' }),
            changePasswordAndRevokeSessions: changePasswordSpy,
          },
          hashProvider: { verify: vi.fn().mockResolvedValue(true), hash },
        })

        const res = await app.request('/password', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword: 'pwd', newPassword: 'new-valid-pwd' }),
        })

        expect(res.status).toBe(403)
        expect(await res.json()).toMatchObject({ type: 'mfa-code-required' })
        expect(hash).not.toHaveBeenCalled()
        expect(changePasswordSpy).not.toHaveBeenCalled()
      })

      it('keeps the hash of the current session when the password is checked inline', async () => {
        const changePasswordSpy = vi.fn().mockResolvedValue(undefined)
        const app = buildApp({
          jwtPayload: { sub: 'u1', sid: 'sess-1' },
          sessionRepository: { findActiveById: vi.fn().mockResolvedValue({ ...OPEN_WINDOW_SESSION, confirmedUntil: null }) },
          userRepository: {
            findById: vi.fn().mockResolvedValue({ id: 'u1', passwordHash: 'old-hash' }),
            changePasswordAndRevokeSessions: changePasswordSpy,
          },
        })

        const res = await app.request('/password', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword: 'pwd', newPassword: 'new-valid-pwd' }),
        })

        expect(res.status).toBe(200)
        expect(changePasswordSpy).toHaveBeenCalledWith('u1', 'new-hashed-pwd', 1700000000, 'hash-sess-1')
      })
    })
  })

  describe('PUT /avatar', () => {
    it('updates avatar URL', async () => {
      const updateAvatarSpy = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({
        userRepository: {
          updateAvatarUrl: updateAvatarSpy,
        },
      })
      const res = await app.request('/avatar', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatarUrl: 'https://beechcms.com/avatar.png' }),
      })
      expect(res.status).toBe(200)
      expect(updateAvatarSpy).toHaveBeenCalledWith('u1', 'https://beechcms.com/avatar.png')
    })
  })

  describe('PUT /avatar without avatarUrl', () => {
    it('returns 400 and leaves the avatar alone, instead of clearing it', async () => {
      const updateAvatarSpy = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({ userRepository: { updateAvatarUrl: updateAvatarSpy } })
      const res = await app.request('/avatar', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      expect(res.status).toBe(400)
      expect(updateAvatarSpy).not.toHaveBeenCalled()
    })
  })

  describe('GET /sessions', () => {
    it('returns a list of user active sessions', async () => {
      const app = buildApp()
      const res = await app.request('/sessions')
      expect(res.status).toBe(200)
      const body = await res.json() as any[]
      expect(body).toEqual([{ id: 'sess-1', created_at: 1900000000, expires_at: 2000000000 }])
    })
  })

  describe('DELETE /sessions/:id', () => {
    it('returns 404 if session to revoke is not found', async () => {
      const app = buildApp({
        sessionRepository: {
          revokeById: vi.fn().mockResolvedValue(false),
        },
      })
      const res = await app.request('/sessions/unknown', {
        method: 'DELETE',
      })
      expect(res.status).toBe(404)
    })

    it('revokes session successfully', async () => {
      const revokeSpy = vi.fn().mockResolvedValue(true)
      const app = buildApp({
        sessionRepository: {
          revokeById: revokeSpy,
        },
      })
      const res = await app.request('/sessions/sess-1', {
        method: 'DELETE',
      })
      expect(res.status).toBe(200)
      expect(revokeSpy).toHaveBeenCalledWith('sess-1', 'u1', expect.any(Number))
    })
  })

  describe('GET /activity', () => {
    it('returns user activity logs in legacy format', async () => {
      const app = buildApp()
      const res = await app.request('/activity')
      expect(res.status).toBe(200)
      const body = await res.json() as any[]
      expect(body).toHaveLength(1)
      expect(body[0].id).toBe('log-1')
      expect(body[0].entity_type).toBe('post')
      expect(body[0].entity_slug).toBe('first-post')
      expect(body[0].entity_id).toBe('post-1')
      expect(body[0].details).toBe('{"ip":"127.0.0.1"}')
    })
  })

  describe('GET /storage', () => {
    it('returns the meter facts and never scans usage', async () => {
      const scan = vi.fn()
      const app = buildApp({ mediaUsageRepository: { scan } })

      const res = await app.request('/storage')

      expect(res.status).toBe(200)
      const body = await res.json() as { totalBytes: number; limitBytes: number; fileCount: number }
      expect(body).toEqual({
        totalBytes: 3072,
        limitBytes: 10 * 1024 * 1024 * 1024,
        fileCount: 5,
        mediaExposure: { state: 'unknown', reason: 'no-cdn', probedKey: null, cause: null, remediation: null },
      })
      expect(scan).not.toHaveBeenCalled()
    })
  })

  describe('GET /notifications', () => {
    it('returns user notification preferences', async () => {
      const app = buildApp()
      const res = await app.request('/notifications')
      expect(res.status).toBe(200)
      const body = await res.json() as any
      expect(body.contentCreate).toBe(true)
      expect(body.contentUpdate).toBe(false)
      expect(body.contentDelete).toBe(true)
      expect(body.mediaUpload).toBe(true)
    })
  })

  describe('PUT /notifications', () => {
    it('updates user notification preferences', async () => {
      const updateNotificationSpy = vi.fn().mockResolvedValue(undefined)
      const app = buildApp({
        userRepository: {
          updateNotificationPreferences: updateNotificationSpy,
        },
      })
      const res = await app.request('/notifications', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentCreate: true,
          contentUpdate: true,
          contentDelete: false,
          mediaUpload: false,
        }),
      })
      expect(res.status).toBe(200)
      expect(updateNotificationSpy).toHaveBeenCalledWith(
        'u1',
        JSON.stringify({
          contentCreate: true,
          contentUpdate: true,
          contentDelete: false,
          mediaUpload: false,
        })
      )
    })
  })

  describe('GET /ui-preferences', () => {
    it('answers 200 with the parsed container of the stored string', async () => {
      const findUiPreferences = vi.fn().mockResolvedValue('{"palettePins":["nav:/content","nav:settings"]}')
      const app = buildApp({ userRepository: { findUiPreferences } })

      const res = await app.request('/ui-preferences')

      expect(res.status).toBe(200)
      expect(await res.json<{ palettePins: string[] }>()).toEqual({ palettePins: ['nav:/content', 'nav:settings'] })
      expect(findUiPreferences).toHaveBeenCalledWith('u1')
    })

    it('answers 404 when findUiPreferences resolves null', async () => {
      const app = buildApp({ userRepository: { findUiPreferences: vi.fn().mockResolvedValue(null) } })

      const res = await app.request('/ui-preferences')

      expect(res.status).toBe(404)
      expect(await res.json<{ error: string }>()).toEqual({ error: 'User not found' })
    })
  })

  describe('PUT /ui-preferences', () => {
    const putUiPreferences = (app: ReturnType<typeof buildApp>, body: string) =>
      app.request('/ui-preferences', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body })

    it('stores the normalized container for the JWT subject and answers with it', async () => {
      const updateUiPreferences = vi.fn().mockResolvedValue(true)
      const app = buildApp({ userRepository: { updateUiPreferences } })

      const res = await putUiPreferences(app, '{}')

      expect(res.status).toBe(200)
      expect(await res.json<{ palettePins: string[] }>()).toEqual({ palettePins: [] })
      expect(updateUiPreferences).toHaveBeenCalledWith('u1', '{"palettePins":[]}')
    })

    it('answers 404 when updateUiPreferences resolves false', async () => {
      const app = buildApp({ userRepository: { updateUiPreferences: vi.fn().mockResolvedValue(false) } })

      const res = await putUiPreferences(app, '{}')

      expect(res.status).toBe(404)
      expect(await res.json<{ error: string }>()).toEqual({ error: 'User not found' })
    })

    const tooLargePins = Array.from({ length: 8 }, (_, index) => `${index}${'é'.repeat(199)}`)
    const refusals: ReadonlyArray<readonly [string, string, Record<string, unknown>]> = [
      ['malformed JSON text', 'not json', { error: 'Invalid JSON body' }],
      ['a null body', 'null', { error: 'Invalid JSON body' }],
      ['an unknown key', JSON.stringify({ theme: 'dark' }), { type: 'ui-preferences-unknown-key', keys: ['theme'] }],
      ['a duplicated pin', JSON.stringify({ palettePins: ['a', 'a'] }), { type: 'ui-preferences-invalid', field: 'palettePins' }],
      ['an over-size container', JSON.stringify({ palettePins: tooLargePins }), { type: 'ui-preferences-too-large', maxBytes: 2048 }],
    ]

    it.each(refusals)('%s answers 400 with its machine-readable refusal and writes nothing', async (_cause, body, expected) => {
      const updateUiPreferences = vi.fn().mockResolvedValue(true)
      const app = buildApp({ userRepository: { updateUiPreferences } })

      const res = await putUiPreferences(app, body)

      expect(res.status).toBe(400)
      expect(await res.json<Record<string, unknown>>()).toEqual(expected)
      expect(updateUiPreferences).not.toHaveBeenCalled()
    })
  })
})
