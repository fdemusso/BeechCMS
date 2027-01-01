// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { SmtpEmailProvider } from './smtp'

describe('SmtpEmailProvider', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['a bare address', ' a@b.co ', { Email: 'a@b.co' }],
    ['a name and an address', 'Ann Lee  <a@b.co> ', { Name: 'Ann Lee', Email: 'a@b.co' }],
    ['an address in brackets without a name', '<a@b.co>', { Email: '<a@b.co>' }],
    ['an unclosed bracket', 'Ann <a@b.co', { Email: 'Ann <a@b.co' }],
  ])('sends %s', async (_case, to, expected) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'))
    vi.stubGlobal('fetch', fetchMock)

    await new SmtpEmailProvider({ baseUrl: 'http://mail.test' }).send({ from: 'x@y.co', to: [to], subject: 's', html: 'h', idempotencyKey: 'k' })

    const [, init] = fetchMock.mock.calls[0] as [string, { body: string }]
    expect(JSON.parse(init.body).To).toEqual([expected])
  })
})
