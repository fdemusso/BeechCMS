// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { Hono } from 'hono'
import type { ActivityActor, ActivityLogEntry } from '@beechcms/core'
import type { AppEnv } from '../../../types'
import { emitSecurityEvent, type SecurityEvent } from './emit-security-event'

const ACTOR: ActivityActor = { id: 'user-sec-1', email: 'ada@example.com', name: 'Ada Lovelace' }
const CLIENT_IP = '203.0.113.7'

describe('emitSecurityEvent', () => {
  let recorded: ActivityLogEntry[]

  beforeEach(() => {
    recorded = []
  })

  async function emit(event: SecurityEvent): Promise<Response> {
    const app = new Hono<AppEnv>()
    app.use('*', async (context, next) => {
      context.set('activityLogger', { log: async (entry: ActivityLogEntry) => { recorded.push(entry) } } as unknown as AppEnv['Variables']['activityLogger'])
      await next()
    })
    app.get('/', (context) => {
      emitSecurityEvent(context, event)
      return context.json({ ok: true })
    })
    return app.request('/', { headers: { 'cf-connecting-ip': CLIENT_IP } })
  }

  it('mfa_verify_failed for login records login_failed with reason wrong-code and the request ip', async () => {
    const response = await emit({ type: 'mfa_verify_failed', actor: ACTOR, flow: 'login' })

    expect(response.status).toBe(200)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      action: 'login_failed',
      entityType: 'auth',
      entityId: ACTOR.id,
      actor: ACTOR,
      details: { ip: CLIENT_IP, reason: 'wrong-code' },
    })
  })

  it('mfa_verify_failed for password-reset records security_alert with op password-reset', async () => {
    const response = await emit({ type: 'mfa_verify_failed', actor: ACTOR, flow: 'password-reset' })

    expect(response.status).toBe(200)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      action: 'security_alert',
      entityType: 'auth',
      entityId: ACTOR.id,
      details: { reason: 'wrong-code', op: 'password-reset' },
    })
  })

  it.each([
    ['password_locked', 'password-locked'],
    ['mfa_locked', 'code-locked'],
  ] as const)('%s records security_alert with reason %s and the flow as op', async (type, reason) => {
    const response = await emit({ type, actor: ACTOR, flow: 'login' })

    expect(response.status).toBe(200)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      action: 'security_alert',
      entityType: 'auth',
      entityId: ACTOR.id,
      details: { ip: CLIENT_IP, reason, op: 'login' },
    })
  })

  it('password_changed records update on user with op password and sessionsRevoked', async () => {
    const response = await emit({ type: 'password_changed', actor: ACTOR })

    expect(response.status).toBe(200)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      action: 'update',
      entityType: 'user',
      entityId: ACTOR.id,
      details: { op: 'password', sessionsRevoked: true, ip: CLIENT_IP },
    })
  })

  it('password_reset with a second factor records update on user with op password-reset, mfa and sessionsRevoked', async () => {
    const response = await emit({ type: 'password_reset', actor: ACTOR, withMfa: true })

    expect(response.status).toBe(200)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      action: 'update',
      entityType: 'user',
      entityId: ACTOR.id,
      details: { op: 'password-reset', mfa: true, sessionsRevoked: true },
    })
  })

  it('mfa_verify_failed for reauth records security_alert with op reauth', async () => {
    const response = await emit({ type: 'mfa_verify_failed', actor: ACTOR, flow: 'reauth' })

    expect(response.status).toBe(200)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      action: 'security_alert',
      entityType: 'auth',
      entityId: ACTOR.id,
      details: { reason: 'wrong-code', op: 'reauth' },
    })
  })

  it.each([
    ['email_change_requested', { op: 'email-change-requested', ip: CLIENT_IP }],
    ['email_changed', { op: 'email-changed', sessionsRevoked: true, ip: CLIENT_IP }],
  ] as const)('%s records update on user and writes no address in the details', async (type, details) => {
    const response = await emit({ type, actor: ACTOR })

    expect(response.status).toBe(200)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({ action: 'update', entityType: 'user', entityId: ACTOR.id, details })
    expect(JSON.stringify(recorded[0].details)).not.toContain('@')
  })

  it('mfa_enabled records update on user with op mfa-enabled and sessionsRevoked', async () => {
    const response = await emit({ type: 'mfa_enabled', actor: ACTOR })

    expect(response.status).toBe(200)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      action: 'update',
      entityType: 'user',
      entityId: ACTOR.id,
      details: { op: 'mfa-enabled', sessionsRevoked: true },
    })
  })

  it('mfa_disabled records update on user with op mfa-disabled', async () => {
    const response = await emit({ type: 'mfa_disabled', actor: ACTOR })

    expect(response.status).toBe(200)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      action: 'update',
      entityType: 'user',
      entityId: ACTOR.id,
      details: { op: 'mfa-disabled' },
    })
  })
})
