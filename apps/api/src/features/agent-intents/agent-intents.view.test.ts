// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import type { AgentIntentRecord } from '@beechcms/core'
import { toIntentDetailView, toIntentView, truncateUtf8 } from './agent-intents.view'

function intentRecord(overrides: Partial<AgentIntentRecord> = {}): AgentIntentRecord {
  return {
    id: 'intent-1', userId: 'user-1', clientId: 'beech-mcp', operationId: 'content.delete', method: 'DELETE',
    path: '/api/content/posts/e1?purge=true', body: '{"note":"stored"}', ifMatch: null, ifNoneMatch: null, bodyHash: 'payload-hash', risk: 'destructive',
    summary: 'Purge an entry', status: 'pending', resultStatus: null, resultBody: null,
    createdAt: 100, expiresAt: 700, decidedAt: null, ...overrides,
  }
}

describe('toIntentView', () => {
  it('exposes the public fields only, without the owner, the payload hash or the request body', () => {
    const record = intentRecord()

    const view = toIntentView(record)

    expect(view).toEqual({
      id: 'intent-1', operationId: 'content.delete', method: 'DELETE', path: '/api/content/posts/e1?purge=true',
      risk: 'destructive', summary: 'Purge an entry', status: 'pending', clientId: 'beech-mcp',
      createdAt: 100, expiresAt: 700, decidedAt: null, result: null,
    })
  })

  it.each([
    ['a JSON body as the parsed value', '{"id":"a"}', { id: 'a' }],
    ['a non-JSON body as the raw text', '<h1>Bad gateway</h1>', '<h1>Bad gateway</h1>'],
    ['a missing body as null', null, null],
  ])('returns the stored result with %s', (_label, resultBody, expected) => {
    const record = intentRecord({ status: 'failed', resultStatus: 502, resultBody })

    const view = toIntentView(record)

    expect(view.result).toEqual({ status: 502, body: expected })
  })
})

describe('toIntentDetailView', () => {
  it('adds the parsed request body and still withholds the owner and the payload hash', () => {
    const record = intentRecord()

    const view = toIntentDetailView(record, 100)

    expect(view.body).toEqual({ note: 'stored' })
    expect(view).not.toHaveProperty('bodyHash')
    expect(view).not.toHaveProperty('userId')
  })

  it.each([
    ['the raw text when it is not JSON', '{broken', '{broken'],
    ['null when the request had none', null, null],
  ])('returns the request body as %s', (_label, body, expected) => {
    const record = intentRecord({ body })

    const view = toIntentDetailView(record, 100)

    expect(view.body).toBe(expected)
  })

  it.each([
    ['pending', 699, 'pending'],
    ['pending', 700, 'expired'],
    ['executed', 700, 'executed'],
    ['rejected', 700, 'rejected'],
  ] as const)('a stored %s intent read at %i is %s (deadline 700)', (status, now, expected) => {
    expect(toIntentDetailView(intentRecord({ status }), now).status).toBe(expected)
  })
})

describe('truncateUtf8', () => {
  it('keeps a text that is exactly at the byte limit', () => {
    const text = 'àà'

    const result = truncateUtf8(text, 4)

    expect(result).toBe('àà')
  })

  it.each([
    ['inside a two-byte character', 'abà', 3, 'ab'],
    ['inside a four-byte character', 'a🌳', 3, 'a'],
    ['between two characters', 'abcd', 2, 'ab'],
  ])('cuts by bytes %s without leaving a partial character', (_label, text, maxBytes, expected) => {
    const result = truncateUtf8(text, maxBytes)

    expect(result).toBe(expected)
  })
})
