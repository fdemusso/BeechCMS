// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { buildConsentBody } from './consent-body'

const REQUEST = new URLSearchParams({
  response_type: 'code',
  client_id: 'client-1',
  redirect_uri: 'https://app.example.com/callback',
  scope: 'content:read content:update',
  state: 'abc',
  code_challenge: 'challenge',
  code_challenge_method: 'S256',
})

describe('buildConsentBody', () => {
  it('sends back the request with the granted scopes', () => {
    const body = buildConsentBody(REQUEST, true, 'content:read')

    expect(body).toEqual({
      response_type: 'code',
      client_id: 'client-1',
      redirect_uri: 'https://app.example.com/callback',
      scope: 'content:read',
      state: 'abc',
      code_challenge: 'challenge',
      code_challenge_method: 'S256',
      approved: true,
    })
  })

  it('keeps the requested scopes on a refusal', () => {
    const body = buildConsentBody(REQUEST, false)

    expect(body.scope).toBe('content:read content:update')
    expect(body.approved).toBe(false)
  })

  it('sends an empty string for a parameter the request lacks', () => {
    const body = buildConsentBody(new URLSearchParams(), false)

    expect(body.state).toBe('')
    expect(body.scope).toBe('')
  })
})
