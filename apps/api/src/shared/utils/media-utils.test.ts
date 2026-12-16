// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect } from 'vitest'
import { extractMediaKey, extractMediaKeysFromData, extractMediaKeysFromValue, rewriteWorkerMediaUrls } from './media-utils'
import type { Seed } from '@beechcms/core'

const CDN_URL = 'https://cdn.example.com'

// ─── extractMediaKey ────────────────────────────────────────────────────────

describe('extractMediaKey', () => {
  it('extracts key for exact CDN origin match', () => {
    expect(extractMediaKey('https://cdn.example.com/1739-avatar.png', CDN_URL)).toBe('1739-avatar.png')
  })

  it('rejects subdomain-confusion URLs (cdn.example.com.attacker.com)', () => {
    const evil = 'https://cdn.example.com.attacker.com/api/media/attacker-key'
    expect(extractMediaKey(evil, CDN_URL)).toBe('attacker-key')
  })

  it('rejects suffix-confusion URLs (cdn.example.comANYTHING)', () => {
    const evil = 'https://cdn.example.comANYTHING'
    expect(extractMediaKey(evil, CDN_URL)).toBeNull()
  })

  it('does not let attacker control key via literal CDN prefix without /api/media/', () => {
    const evil = 'https://cdn.example.com.attacker.com/ATTACKER_CHOSEN_KEY'
    expect(extractMediaKey(evil, CDN_URL)).toBeNull()
  })

  it('falls back to /api/media/ pattern when no cdnUrl configured', () => {
    expect(extractMediaKey('https://x.com/api/media/123-foto.png')).toBe('123-foto.png')
  })

  it('falls back to /api/media/ pattern when origin does not match cdnUrl', () => {
    expect(extractMediaKey('https://other.com/api/media/123-foto.png', CDN_URL)).toBe('123-foto.png')
  })

  it('extracts key correctly when CDN URL has trailing slashes and media URL has double leading slash', () => {
    expect(extractMediaKey('https://cdn.example.com//1739-avatar.png', 'https://cdn.example.com/')).toBe('1739-avatar.png')
    expect(extractMediaKey('https://cdn.example.com///folder/sub/1739-avatar.png', 'https://cdn.example.com///')).toBe('folder/sub/1739-avatar.png')
  })

  it('extracts key correctly when CDN URL contains a pathname prefix', () => {
    expect(extractMediaKey('https://cdn.example.com/assets/1739-avatar.png', 'https://cdn.example.com/assets')).toBe('1739-avatar.png')
    expect(extractMediaKey('https://cdn.example.com/assets/1739-avatar.png', 'https://cdn.example.com/assets/')).toBe('1739-avatar.png')
    expect(extractMediaKey('https://cdn.example.com/assets/nested/1739-avatar.png', 'https://cdn.example.com/assets')).toBe('nested/1739-avatar.png')
    expect(extractMediaKey('https://cdn.example.com/assets/nested/1739-avatar.png', 'https://cdn.example.com/assets/')).toBe('nested/1739-avatar.png')
    expect(extractMediaKey('https://cdn.example.com/v1/media/1739-avatar.png', 'https://cdn.example.com/v1/media')).toBe('1739-avatar.png')
  })

  it('does not match CDN prefix if pathname does not match prefix boundary', () => {
    expect(extractMediaKey('https://cdn.example.com/assets-other/1739-avatar.png', 'https://cdn.example.com/assets')).toBeNull()
    expect(extractMediaKey('https://cdn.example.com/other/1739-avatar.png', 'https://cdn.example.com/assets')).toBeNull()
    expect(extractMediaKey('https://cdn.example.com/assets', 'https://cdn.example.com/assets')).toBeNull()
  })

  it('returns null for unrelated strings', () => {
    expect(extractMediaKey('not a url', CDN_URL)).toBeNull()
  })

  it('safely handles malformed percent-encoded sequences without throwing URIError (issue #355)', () => {
    expect(extractMediaKey('https://example.com/api/media/discount_%E0%A4%A.png')).toBeNull()
    expect(extractMediaKey('/api/media/promo%99.png')).toBeNull()
    expect(extractMediaKey('https://cdn.example.com/%E0%A4%A.png', CDN_URL)).toBeNull()
    expect(extractMediaKey('https://cdn.example.com/assets/invalid_%E0%A4%A.png', 'https://cdn.example.com/assets')).toBeNull()
    expect(extractMediaKey('https://cdn.example.com/api/media/%E0%A4%A.png', CDN_URL)).toBeNull()
  })

  it('does not greedily match multi-URL or space-separated strings (issue #357)', () => {
    expect(extractMediaKey('/api/media/pic1.png and /api/media/pic2.png')).toBe('pic1.png')
    expect(extractMediaKey('https://example.com/api/media/pic1.png" data-other="/api/media/pic2.png"')).toBe('pic1.png')
    expect(extractMediaKey('/api/media/pic1.png /api/media/pic2.png')).toBe('pic1.png')
  })
})

// ─── extractMediaKeysFromData ───────────────────────────────────────────────

describe('extractMediaKeysFromData', () => {
  const SEED = {
    slug: 'articoli',
    displayNameAlias: 'title',
    allowDrafts: true,
    branches: [
      { id: 'br_01', alias: 'cover', type: 'file' },
      { id: 'br_02', alias: 'gallery', type: 'json' },
    ],
  } as unknown as Seed

  it('falls back to /api/media/ pattern instead of trusting subdomain-confusion prefix', () => {
    const evil = 'https://cdn.example.com.attacker.com/api/media/victim-key'
    const keys = extractMediaKeysFromData(SEED, { cover: evil }, CDN_URL)
    expect(keys).toEqual(['victim-key'])
  })

  it('extracts legit key from same-origin CDN URL', () => {
    const keys = extractMediaKeysFromData(SEED, { cover: `${CDN_URL}/1739-avatar.png` }, CDN_URL)
    expect(keys).toEqual(['1739-avatar.png'])
  })

  it('extracts legit key from CDN URL with pathname prefix', () => {
    const cdnWithPrefix = 'https://cdn.example.com/assets'
    const keys = extractMediaKeysFromData(
      SEED,
      {
        cover: 'https://cdn.example.com/assets/1739-avatar.png',
        gallery: [
          'https://cdn.example.com/assets/gallery-1.png',
          'https://cdn.example.com/assets/sub/gallery-2.png',
        ],
      },
      cdnWithPrefix
    )
    expect(keys).toEqual(['1739-avatar.png', 'gallery-1.png', 'sub/gallery-2.png'])
  })

  it('safely ignores inherited prototype properties without false matches or errors', () => {
    const pollutedData = Object.create({
      cover: 'https://cdn.example.com/evil-prototype.png',
      gallery: ['https://cdn.example.com/evil-gallery.png'],
      constructor: 'https://cdn.example.com/evil-constructor.png',
      toString: 'https://cdn.example.com/evil-toString.png',
    })

    const keys = extractMediaKeysFromData(SEED, pollutedData, CDN_URL)
    expect(keys).toEqual([])
  })

  it('extracts media keys from repeater branches with object arrays and serialized JSON (issue #356)', () => {
    const seedWithRepeater = {
      slug: 'pages',
      displayNameAlias: 'title',
      allowDrafts: true,
      branches: [
        { id: 'br_01', alias: 'cover', type: 'file' },
        {
          id: 'br_slides',
          alias: 'slides',
          type: 'repeater',
          fields: [{ id: 'br_img', alias: 'image', type: 'file' }],
        },
      ],
    } as unknown as Seed

    const parsedData = {
      cover: `${CDN_URL}/cover.png`,
      slides: [
        { image: `${CDN_URL}/slide1.png`, caption: 'First' },
        { image: `${CDN_URL}/slide2.png`, caption: 'Second' },
      ],
    }
    expect(extractMediaKeysFromData(seedWithRepeater, parsedData, CDN_URL)).toEqual([
      'cover.png',
      'slide1.png',
      'slide2.png',
    ])

    const rawDbData = {
      cover: `${CDN_URL}/cover.png`,
      slides: JSON.stringify([
        { image: `${CDN_URL}/slide1.png` },
        { image: `${CDN_URL}/slide2.png` },
      ]),
    }
    expect(extractMediaKeysFromData(seedWithRepeater, rawDbData, CDN_URL)).toEqual([
      'cover.png',
      'slide1.png',
      'slide2.png',
    ])
  })

  it('safely handles malformed percent-encoded sequences in entry data without throwing URIError (issue #355)', () => {
    const malformedData = {
      cover: 'https://example.com/api/media/discount_%E0%A4%A.png',
      gallery: ['/api/media/promo%99.png', 'https://cdn.example.com/valid.png'],
    }
    const keys = extractMediaKeysFromData(SEED, malformedData, CDN_URL)
    expect(keys).toEqual(['valid.png'])
  })

  it('extracts all individual media keys from multi-URL or space-separated strings without greedy corruption (issue #357)', () => {
    const multiData = {
      cover: '/api/media/pic1.png and /api/media/pic2.png',
      gallery: '<img src="/api/media/gallery1.png" alt="one"><img src="/api/media/gallery2.png" alt="two">',
    }
    const keys = extractMediaKeysFromData(SEED, multiData)
    expect(keys).toEqual(['pic1.png', 'pic2.png', 'gallery1.png', 'gallery2.png'])
  })

  it('extracts multiple CDN media keys from rich strings when cdnUrl is configured (issue #357)', () => {
    const multiData = {
      cover: `${CDN_URL}/assets/pic1.png and ${CDN_URL}/assets/pic2.png`,
      gallery: `<a href="${CDN_URL}/assets/nested/doc.pdf">Doc</a> [photo](${CDN_URL}/assets/gallery1.png)`,
    }
    const keys = extractMediaKeysFromData(SEED, multiData, `${CDN_URL}/assets`)
    expect(keys).toEqual(['pic1.png', 'pic2.png', 'nested/doc.pdf', 'gallery1.png'])
  })
})



// ─── extractMediaKeysFromValue ──────────────────────────────────────────────

describe('extractMediaKeysFromValue', () => {
  it('collects keys from nested arrays, objects and JSON strings, deduplicated', () => {
    const value = {
      cover: '/api/media/a.png',
      gallery: [{ src: '/api/media/b.png' }, '/api/media/a.png'],
      blob: JSON.stringify({ inner: ['/api/media/c.png'] }),
    }

    const keys = extractMediaKeysFromValue(value)

    expect([...keys].sort()).toEqual(['a.png', 'b.png', 'c.png'])
  })

  it('returns no keys for null and for strings without a media URL', () => {
    expect(extractMediaKeysFromValue(null)).toEqual([])
    expect(extractMediaKeysFromValue('plain text, no media')).toEqual([])
  })
})

// ─── rewriteWorkerMediaUrls ─────────────────────────────────────────────────

const ORIGINS = new Set(['https://cms.example.com'])

function tag(key: string, query: URLSearchParams): URLSearchParams {
  query.set('k', key)
  return query
}

describe('rewriteWorkerMediaUrls', () => {
  it('rewrites relative URLs and absolute URLs on a known origin, keeping their existing query', async () => {
    const text = '{"a":"/api/media/1-x-a.png","b":"https://cms.example.com/api/media/1-x-b.png?preset=card"}'

    const result = await rewriteWorkerMediaUrls(text, ORIGINS, tag)

    expect(result).toBe('{"a":"/api/media/1-x-a.png?k=1-x-a.png","b":"https://cms.example.com/api/media/1-x-b.png?preset=card&k=1-x-b.png"}')
  })

  it('leaves another host alone, including its own /api/media/ path', async () => {
    // A grant for one of our keys must never be attached to a URL that sends it to someone else.
    const text = '<img src="https://evil.example/api/media/1-x-a.png"><img src="https://evil.example/x/api/media/1-x-b.png">'

    const result = await rewriteWorkerMediaUrls(text, ORIGINS, tag)

    expect(result).toBe(text)
  })

  it('stops at the escaped quote that ends a URL inside a JSON-encoded rich text string', async () => {
    const text = JSON.stringify({ body: JSON.stringify({ src: '/api/media/1-x-a.png' }) })

    const result = await rewriteWorkerMediaUrls(text, ORIGINS, tag)

    expect(JSON.parse(JSON.parse(result).body)).toEqual({ src: '/api/media/1-x-a.png?k=1-x-a.png' })
  })

  it('passes the decoded storage key and keeps the encoded form in the URL', async () => {
    const text = '"/api/media/1-x-my%20photo.png"'
    const seen: string[] = []

    const result = await rewriteWorkerMediaUrls(text, ORIGINS, (key, query) => {
      seen.push(key)
      return query
    })

    expect(seen).toEqual(['1-x-myphoto.png'])
    expect(result).toBe(text)
  })

  it('drops the query separator when the rewrite empties the query', async () => {
    const text = '"/api/media/1-x-a.png?exp=1&sig=abc"'

    const result = await rewriteWorkerMediaUrls(text, ORIGINS, () => new URLSearchParams())

    expect(result).toBe('"/api/media/1-x-a.png"')
  })
})
