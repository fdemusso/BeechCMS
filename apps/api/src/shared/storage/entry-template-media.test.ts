// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from 'vitest'
import type { IEntryTemplateRepository } from '@beechcms/core'
import { withoutEntryTemplateMedia } from './entry-template-media'

// No canonical template fixture exists in @beechcms/testing; the stored blob shape is the contract under test.
type StoredValues = Awaited<ReturnType<IEntryTemplateRepository['listAllStoredValues']>>

function makeSource(stored: StoredValues) {
  return { listAllStoredValues: vi.fn().mockResolvedValue(stored) }
}

describe('withoutEntryTemplateMedia', () => {
  it('removes a key held by a plain template value and keeps the others in order', async () => {
    const source = makeSource([{ br_06: { v: 'http://localhost/api/media/held.png' } }])

    const result = await withoutEntryTemplateMedia(['first.png', 'held.png', 'last.png'], source)

    expect(result).toEqual(['first.png', 'last.png'])
  })

  it('ignores sealed template values', async () => {
    const source = makeSource([{ br_06: { enc: 'v1:/api/media/sealed.png' } }])

    const result = await withoutEntryTemplateMedia(['sealed.png'], source)

    expect(result).toEqual(['sealed.png'])
  })

  it('returns an empty list for no keys without reading templates', async () => {
    const source = makeSource([])

    const result = await withoutEntryTemplateMedia([], source)

    expect(result).toEqual([])
    expect(source.listAllStoredValues).not.toHaveBeenCalled()
  })

  it('matches a template URL in CDN form when the CDN url is configured', async () => {
    const source = makeSource([{ br_06: { v: 'https://cdn.example.com/held.png' } }])

    const result = await withoutEntryTemplateMedia(['held.png', 'other.png'], source, 'https://cdn.example.com')

    expect(result).toEqual(['other.png'])
  })

  it('rejects when the templates cannot be read', async () => {
    const source = { listAllStoredValues: vi.fn().mockRejectedValue(new Error('d1 unavailable')) }

    await expect(withoutEntryTemplateMedia(['a.png'], source)).rejects.toThrow('d1 unavailable')
  })
})
