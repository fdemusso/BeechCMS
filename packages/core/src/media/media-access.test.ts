// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import type { Branch, Seed } from '../engine/types.js'
import { mediaPublicationNarrowed, mediaPublicationSignature, publicMediaBranches } from './media-access.js'

function seedWith(branches: Branch[], allowPublicRead = true): Seed {
  return { slug: 'docs', label: 'Docs', displayNameAlias: 'title', allowPublicRead, branches }
}

const title: Branch = { id: 'br_01', alias: 'title', label: 'Title', type: 'text' }
const cover: Branch = { id: 'br_02', alias: 'cover', label: 'Cover', type: 'file' }
const body: Branch = { id: 'br_03', alias: 'body', label: 'Body', type: 'richtext' }

const PUBLISHED = { publishedOnly: true }

describe('publicMediaBranches', () => {
  it('returns the media-carrying branches an anonymous caller of the public API receives', () => {
    const branches = publicMediaBranches(seedWith([title, cover, body]))

    expect(branches.map((branch) => branch.alias)).toEqual(['cover', 'body'])
  })

  it('includes a public group, whose sub-fields can hold a file', () => {
    const hero: Branch = { id: 'br_04', alias: 'hero', label: 'Hero', type: 'group', fields: [{ ...cover, alias: 'image' }] }

    const branches = publicMediaBranches(seedWith([title, hero]))

    expect(branches.map((branch) => branch.alias)).toEqual(['hero'])
  })

  it('returns nothing for a seed without public read', () => {
    expect(publicMediaBranches(seedWith([cover, body], false))).toEqual([])
  })

  it('leaves out every branch the public API hides or masks', () => {
    const hidden: Branch[] = [
      { ...cover, alias: 'internal', policies: { classification: 'internal' } },
      { ...cover, alias: 'confidential', policies: { classification: 'confidential' } },
      { ...cover, alias: 'restricted', policies: { classification: 'restricted' } },
      { ...cover, alias: 'not_public', policies: { public: false } },
      { ...cover, alias: 'hidden', policies: { visibility: 'hidden' } },
      { ...cover, alias: 'masked', policies: { visibility: 'masked' } },
    ]

    expect(publicMediaBranches(seedWith(hidden))).toEqual([])
  })
})

describe('mediaPublicationSignature', () => {
  it('names which entries count and the public media aliases in a stable order', () => {
    expect(mediaPublicationSignature(seedWith([body, cover]), PUBLISHED)).toBe('published:body,cover')
    expect(mediaPublicationSignature(seedWith([body, cover]), { publishedOnly: false })).toBe('any:body,cover')
  })

  it('is empty for a seed whose files can never be public', () => {
    expect(mediaPublicationSignature(seedWith([cover], false), PUBLISHED)).toBe('')
  })
})

describe('mediaPublicationNarrowed', () => {
  it('reports the changes that can make a public file private', () => {
    const cases: Array<[previous: string, next: string, narrowed: boolean]> = [
      ['published:body,cover', 'published:cover', true],
      ['published:cover', '', true],
      ['any:cover', 'published:cover', true],
      ['published:cover', 'published:body,cover', false],
      ['published:cover', 'any:cover', false],
      ['', 'published:cover', false],
    ]

    for (const [previous, next, narrowed] of cases) {
      expect(mediaPublicationNarrowed(previous, next), `${previous} → ${next}`).toBe(narrowed)
    }
  })
})
