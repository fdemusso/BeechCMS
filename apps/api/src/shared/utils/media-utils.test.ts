// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect } from 'vitest'
import {
  extractMediaKey,
  extractMediaKeysFromData,
  extractMediaKeysFromValue,
  rewriteWorkerMediaUrls,
} from './media-utils'
import type { Seed } from '@beechcms/core'

const CDN_URL = 'https://cdn.example.com'

// ─── extractMediaKey ────────────────────────────────────────────────────────

describe('extractMediaKey', () => {
  it('extracts the key from the CDN form that fronts the Worker route, query included', () => {
    expect(extractMediaKey('https://cdn.example.com/api/media/1739-avatar.png')).toBe('1739-avatar.png')
    expect(extractMediaKey('https://cdn.example.com/api/media/folder/a%20b.png?exp=1&sig=2')).toBe('folder/a b.png')
  })

  it('takes the key from the /api/media/ path whatever the host is', () => {
    expect(extractMediaKey('https://x.com/api/media/123-foto.png')).toBe('123-foto.png')
    expect(extractMediaKey('https://cdn.example.com.attacker.com/api/media/attacker-key')).toBe('attacker-key')
  })

  it('does not take a key from a URL without the /api/media/ path', () => {
    expect(extractMediaKey('https://cdn.example.com/1739-avatar.png')).toBeNull()
    expect(extractMediaKey('https://cdn.example.comANYTHING')).toBeNull()
  })

  it('returns null for unrelated strings', () => {
    expect(extractMediaKey('not a url')).toBeNull()
  })

  it('safely handles malformed percent-encoded sequences without throwing URIError (issue #355)', () => {
    expect(extractMediaKey('https://example.com/api/media/discount_%E0%A4%A.png')).toBeNull()
    expect(extractMediaKey('/api/media/promo%99.png')).toBeNull()
    expect(extractMediaKey('https://cdn.example.com/api/media/%E0%A4%A.png')).toBeNull()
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

  it('collects the real key, and nothing else, from the CDN form that fronts the Worker route', () => {
    const keys = extractMediaKeysFromData(SEED, {
      cover: `${CDN_URL}/api/media/1739-avatar.png?exp=1&sig=2`,
      gallery: [`${CDN_URL}/api/media/sub/g.png`],
    })
    expect(keys.sort()).toEqual(['1739-avatar.png', 'sub/g.png'])
  })

  it('collects keys from CDN URLs embedded in rich text', () => {
    const html = `<img src="${CDN_URL}/api/media/new.png"><a href="${CDN_URL}/api/media/doc.pdf">Doc</a>`
    expect(extractMediaKeysFromValue(html).sort()).toEqual(['doc.pdf', 'new.png'])
  })

  it('safely ignores inherited prototype properties without false matches or errors', () => {
    const pollutedData = Object.create({
      cover: 'https://cdn.example.com/api/media/evil-prototype.png',
      gallery: ['https://cdn.example.com/api/media/evil-gallery.png'],
      constructor: 'https://cdn.example.com/api/media/evil-constructor.png',
      toString: 'https://cdn.example.com/api/media/evil-toString.png',
    })

    const keys = extractMediaKeysFromData(SEED, pollutedData)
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
      cover: `${CDN_URL}/api/media/cover.png`,
      slides: [
        { image: `${CDN_URL}/api/media/slide1.png`, caption: 'First' },
        { image: `${CDN_URL}/api/media/slide2.png`, caption: 'Second' },
      ],
    }
    expect(extractMediaKeysFromData(seedWithRepeater, parsedData)).toEqual([
      'cover.png',
      'slide1.png',
      'slide2.png',
    ])

    const rawDbData = {
      cover: `${CDN_URL}/api/media/cover.png`,
      slides: JSON.stringify([
        { image: `${CDN_URL}/api/media/slide1.png` },
        { image: `${CDN_URL}/api/media/slide2.png` },
      ]),
    }
    expect(extractMediaKeysFromData(seedWithRepeater, rawDbData)).toEqual([
      'cover.png',
      'slide1.png',
      'slide2.png',
    ])
  })

  const seedWithGroup = {
    slug: 'pages',
    displayNameAlias: 'title',
    allowDrafts: true,
    branches: [
      {
        id: 'br_cover',
        alias: 'cover',
        type: 'group',
        fields: [
          { id: 'br_img', alias: 'image', type: 'file' },
          { id: 'br_alt', alias: 'alt', type: 'text' },
        ],
      },
    ],
  } as unknown as Seed

  it('extracts the media key from the file sub-field of a deserialized group', () => {
    const keys = extractMediaKeysFromData(seedWithGroup, { cover: { image: `${CDN_URL}/api/media/cover.png`, alt: 'A' } })

    expect(keys).toEqual(['cover.png'])
  })

  it('extracts the media key from the file sub-field of a group read raw from DB', () => {
    const keys = extractMediaKeysFromData(seedWithGroup, { cover: JSON.stringify({ image: `${CDN_URL}/api/media/cover.png` }) })

    expect(keys).toEqual(['cover.png'])
  })

  it('ignores a text branch holding a media URL, so the filter does not widen', () => {
    const seedWithText = {
      slug: 'pages',
      displayNameAlias: 'title',
      allowDrafts: true,
      branches: [{ id: 'br_note', alias: 'note', type: 'text' }],
    } as unknown as Seed

    const keys = extractMediaKeysFromData(seedWithText, { note: `${CDN_URL}/api/media/note.png` })

    expect(keys).toEqual([])
  })

  it('safely handles malformed percent-encoded sequences in entry data without throwing URIError (issue #355)', () => {
    const malformedData = {
      cover: 'https://example.com/api/media/discount_%E0%A4%A.png',
      gallery: ['/api/media/promo%99.png', 'https://cdn.example.com/api/media/valid.png'],
    }
    const keys = extractMediaKeysFromData(SEED, malformedData)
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
})



describe('extractMediaKeysFromData with a rich text branch', () => {
  it('collects a key from a rich text branch', () => {
    const seed: Seed = {
      slug: 'posts',
      label: 'Post',
      displayNameAlias: 'title',
      branches: [{ id: 'br_01', alias: 'body', type: 'richtext', label: 'Body' }],
    }

    const keys = extractMediaKeysFromData(seed, { body: '<p><img src="/api/media/embedded.png?w=320"></p>' })

    expect(keys).toEqual(['embedded.png'])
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

  it('stops a key at a backslash and at a comma', () => {
    // A JSON-escaped string ends in `\"` and a list is comma-separated: neither may glue onto the key.
    const escaped = '{\\"src\\":\\"/api/media/escaped.png\\"}'
    const list = '/api/media/first.png,/api/media/second.png'

    const keys = [...extractMediaKeysFromValue(escaped), ...extractMediaKeysFromValue(list)]

    expect(keys).toEqual(['escaped.png', 'first.png', 'second.png'])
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
