// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ResendEmailProvider } from './resend'

const EMAIL = { from: 'x@y.co', to: ['a@b.co'], subject: 's', html: 'h', idempotencyKey: 'key-1' }
const refusal = (status: number, name: string, headers?: Record<string, string>) =>
  Response.json({ statusCode: status, name, message: 'Only a@b.co is allowed' }, { status, headers })

describe('ResendEmailProvider', () => {
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => vi.unstubAllGlobals())

  it('sends the idempotency key as a header and keeps it out of the body', async () => {
    fetchMock.mockResolvedValue(new Response('{}'))

    await new ResendEmailProvider('k').send(EMAIL)

    const [, init] = fetchMock.mock.calls[0]
    expect(new Headers(init.headers).get('Idempotency-Key')).toBe('key-1')
    expect(JSON.parse(init.body as string)).toEqual({ from: 'x@y.co', to: ['a@b.co'], subject: 's', html: 'h' })
  })

  it.each([
    [429, 'rate_limit_exceeded', true],
    [409, 'concurrent_idempotent_requests', true],
    [500, 'application_error', true],
    [503, 'service_unavailable', true],
    [429, 'daily_quota_exceeded', false],
    [429, 'monthly_quota_exceeded', false],
    [409, 'invalid_idempotent_request', false],
    [401, 'validation_error', false],
    [403, 'validation_error', false],
  ])('%i %s is temporary: %s', async (status, name, temporary) => {
    fetchMock.mockResolvedValue(refusal(status, name))

    const sending = new ResendEmailProvider('k').send(EMAIL)

    await expect(sending).rejects.toMatchObject({ temporary, message: `Resend refused the email: HTTP ${status} ${name}` })
  })

  it('a 5xx without a JSON body is temporary', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }))

    const sending = new ResendEmailProvider('k').send(EMAIL)

    await expect(sending).rejects.toMatchObject({ temporary: true, message: 'Resend refused the email: HTTP 502' })
  })

  it('a dropped connection is temporary, because the key prevents a second copy', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network connection lost'))

    const sending = new ResendEmailProvider('k').send(EMAIL)

    await expect(sending).rejects.toMatchObject({ temporary: true })
  })

  it.each([
    ['2', 2],
    ['Wed, 21 Oct 2026 07:28:00 GMT', undefined],
  ])('reads Retry-After %s as %s', async (header, retryAfterSeconds) => {
    fetchMock.mockResolvedValue(refusal(429, 'rate_limit_exceeded', { 'Retry-After': header }))

    const sending = new ResendEmailProvider('k').send(EMAIL)

    await expect(sending).rejects.toMatchObject({ retryAfterSeconds })
  })

  it('in development, quotes the explanation of Resend', async () => {
    fetchMock.mockResolvedValue(refusal(403, 'validation_error'))

    const sending = new ResendEmailProvider('k', true).send(EMAIL)

    await expect(sending).rejects.toThrow('HTTP 403 validation_error Only a@b.co is allowed')
  })
})
