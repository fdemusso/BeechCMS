// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import type { LocaleConfig } from '@beechcms/core'
import { etagOf, matchesEtag, publicCacheKey, revisionToken, revisionVector } from './cache-token'
import type { PublicLanguage } from '../localization/public-language'

const CONFIG: LocaleConfig = { locales: ['en', 'it'], defaultLocale: 'en' }
const PARTS = { fingerprint: 'fp1', publishedOnly: true, vector: 'seed:posts=3' }

describe('revisionVector', () => {
  it('lists scope=revision in scope order and reads a scope with no row as 0', () => {
    const vector = revisionVector(['seed:a', 'seed:b'], new Map([['seed:b', 4]]))

    expect(vector).toBe('seed:a=0|seed:b=4')
  })
})

describe('revisionToken', () => {
  it('is stable for the same parts', async () => {
    expect(await revisionToken(PARTS)).toBe(await revisionToken({ ...PARTS }))
  })

  it('is URL-safe and short', async () => {
    expect(await revisionToken(PARTS)).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('changes when a revision, the schema fingerprint or the published-only flag changes', async () => {
    const base = await revisionToken(PARTS)

    const tokens = await Promise.all([
      revisionToken({ ...PARTS, vector: 'seed:posts=4' }),
      revisionToken({ ...PARTS, fingerprint: 'fp2' }),
      revisionToken({ ...PARTS, publishedOnly: false }),
    ])

    expect(tokens).not.toContain(base)
    expect(new Set(tokens).size).toBe(3)
  })
})

describe('publicCacheKey', () => {
  it('adds the revision token to the URL, so a new revision is a new key', () => {
    const request = new Request('https://cms.test/api/v1/public/posts?page=2')

    const key = publicCacheKey(request, undefined, 'tok')

    expect(new URL(key.url).searchParams.get('__beech_rev')).toBe('tok')
    expect(new URL(key.url).searchParams.get('page')).toBe('2')
    expect(key.method).toBe('GET')
  })

  it('keeps the resolved language in the key next to the token', () => {
    const request = new Request('https://cms.test/api/v1/public/posts')
    const language: PublicLanguage = { mode: 'single', locale: 'it', config: CONFIG }

    const key = publicCacheKey(request, language, 'tok')

    expect(new URL(key.url).searchParams.get('__beech_lang')).toBe('it')
    expect(new URL(key.url).searchParams.get('__beech_rev')).toBe('tok')
  })

  it('gives two tokens two different keys for the same request', () => {
    const request = new Request('https://cms.test/api/v1/public/posts')

    expect(publicCacheKey(request, undefined, 'a').url).not.toBe(publicCacheKey(request, undefined, 'b').url)
  })
})

describe('matchesEtag', () => {
  const etag = etagOf('tok')

  it('matches the exact validator, a weak copy of it and one entry of a list', () => {
    expect(matchesEtag(etag, etag)).toBe(true)
    expect(matchesEtag(`W/${etag}`, etag)).toBe(true)
    expect(matchesEtag(`"other", ${etag}`, etag)).toBe(true)
  })

  it('matches the wildcard', () => {
    expect(matchesEtag('*', etag)).toBe(true)
  })

  it('does not match another validator or a missing header', () => {
    expect(matchesEtag('"other"', etag)).toBe(false)
    expect(matchesEtag(undefined, etag)).toBe(false)
    expect(matchesEtag('', etag)).toBe(false)
  })
})
