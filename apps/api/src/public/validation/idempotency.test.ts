// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { defineSeed, type IPrivacyService } from '@beechcms/core'
import { buildRequestFingerprint, buildStoredFingerprint, parseIdempotencyKey, parseIdempotentEntry, withoutMintedRowIds } from './idempotency'

describe('parseIdempotencyKey', () => {
  it('maps missing, blank and over-128-character headers to null and trims the rest', () => {
    const cases: Array<[string | undefined, string | null]> = [
      [undefined, null],
      ['', null],
      ['   ', null],
      ['k'.repeat(129), null],
      ['  retry-1  ', 'retry-1'],
      ['k'.repeat(128), 'k'.repeat(128)],
    ]

    const results = cases.map(([raw]) => parseIdempotencyKey(raw))

    expect(results).toEqual(cases.map(([, expected]) => expected))
  })
})

describe('buildRequestFingerprint', () => {
  const base = { seedSlug: 'public_json', statusValue: 'draft', slug: null }

  it('gives the same fingerprint to payloads that differ only in JSON object member order', async () => {
    const first = await buildRequestFingerprint({ ...base, data: { title: 'Prefs', settings: { a: 1, nested: { x: true, y: [1, 2] } } } })

    const retry = await buildRequestFingerprint({ ...base, data: { settings: { nested: { y: [1, 2], x: true }, a: 1 }, title: 'Prefs' } })

    expect(retry).toBe(first)
  })

  it('gives a different fingerprint when array order changes, because array order is data', async () => {
    const first = await buildRequestFingerprint({ ...base, data: { settings: { y: [1, 2] } } })

    const retry = await buildRequestFingerprint({ ...base, data: { settings: { y: [2, 1] } } })

    expect(retry).not.toBe(first)
  })
})

describe('withoutMintedRowIds', () => {
  it('drops the _id of rows that got one in this attempt and keeps every other value', () => {
    const data = { title: 'Order', lines: [{ _id: 'minted', item: 'tyre' }, { _id: 'sent', item: 'rim' }, 'loose', null] }

    const result = withoutMintedRowIds(data, new Set(['minted']))

    expect(result).toEqual({ title: 'Order', lines: [{ item: 'tyre' }, { _id: 'sent', item: 'rim' }, 'loose', null] })
  })
})

describe('buildStoredFingerprint', () => {
  const seed = defineSeed({
    slug: 'leads',
    label: 'Lead',
    displayNameAlias: 'title',
    branches: [
      { id: 'br_01', alias: 'title', label: 'Title', type: 'text' },
      { id: 'br_02', alias: 'code', label: 'Code', type: 'text', policies: { classification: 'confidential' } },
    ],
  })
  const privacy = { hash: async (value: string) => `keyed:${value}` } as unknown as IPrivacyService
  const input = (data: Record<string, unknown>) => ({ seedSlug: 'leads', statusValue: 'draft', slug: null, data })

  it('keys the digest only when the submission carries a protected value', async () => {
    const plain = await buildStoredFingerprint(seed, input({ title: 'A' }), privacy)
    const protectedValue = await buildStoredFingerprint(seed, input({ title: 'A', code: 'X' }), privacy)

    expect(plain).toBe(await buildRequestFingerprint(input({ title: 'A' })))
    expect(protectedValue).toBe(`keyed:${await buildRequestFingerprint(input({ title: 'A', code: 'X' }))}`)
  })
})

describe('parseIdempotentEntry', () => {
  it('reads the id and slug, and answers null for anything else', () => {
    const stored = ['{"id":"a","slug":"b","extra":1}', '{"id":"a"}', '{"slug":"b"}', 'not json', 'null']

    const results = stored.map(parseIdempotentEntry)

    expect(results).toEqual([{ id: 'a', slug: 'b' }, null, null, null, null])
  })
})
