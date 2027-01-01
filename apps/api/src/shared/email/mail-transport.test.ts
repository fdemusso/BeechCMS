// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from 'vitest'
import { resolveMailTransport } from './mail-transport'

describe('resolveMailTransport', () => {
  it.each([
    ['only RESEND_API_KEY', { RESEND_API_KEY: 'resend' }, 'resend'],
    ['only EMAIL_API_KEY', { EMAIL_API_KEY: 'email' }, 'email'],
    ['both keys', { RESEND_API_KEY: 'resend', EMAIL_API_KEY: 'email' }, 'email'],
    ['an empty EMAIL_API_KEY', { RESEND_API_KEY: 'resend', EMAIL_API_KEY: '' }, 'resend'],
  ])('with %s, sends through Resend', (_label, env, apiKey) => {
    const transport = resolveMailTransport({ ...env, EMAIL_FROM: 'Site <a@example.com>' })

    expect(transport).toEqual({ provider: 'resend', apiKey, from: 'Site <a@example.com>' })
  })

  it('with the smtp provider, points at the Mailpit API', () => {
    const transport = resolveMailTransport({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'localhost' })

    expect(transport).toMatchObject({ provider: 'smtp', smtpBaseUrl: 'http://localhost:8025' })
  })

  it.each([
    ['nothing set', {}],
    ['smtp without a host', { EMAIL_PROVIDER: 'smtp', RESEND_API_KEY: 'resend' }],
  ])('with %s, reports that no email can leave', (_label, env) => {
    const transport = resolveMailTransport(env)

    expect(transport).toBeNull()
  })

  it('with a service of the project, uses it instead of Resend', () => {
    const service = { send: async () => {} }
    const env = { RESEND_API_KEY: 'resend', EMAIL_FROM: 'Site <a@example.com>' }
    const emailProvider = vi.fn(() => service)

    const transport = resolveMailTransport(env, emailProvider)

    expect(transport).toEqual({ provider: service, apiKey: '', from: 'Site <a@example.com>' })
    expect(emailProvider).toHaveBeenCalledWith(env)
  })

  it('when the service of the project cannot send, does not fall back to Resend', () => {
    const transport = resolveMailTransport({ RESEND_API_KEY: 'resend' }, () => null)

    expect(transport).toBeNull()
  })

  it('with the smtp provider, prefers Mailpit to the service of the project', () => {
    const transport = resolveMailTransport({ EMAIL_PROVIDER: 'smtp', SMTP_HOST: 'localhost' }, () => ({ send: async () => {} }))

    expect(transport).toMatchObject({ provider: 'smtp' })
  })
})
