// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from 'vitest'
import { MEDIA_USAGE_TOKEN_PATTERN, mediaUsageToken } from './media-usage.js'
import type { MediaReference } from './media-usage.repository.js'

const liveEntry: MediaReference = { kind: 'entry', seedSlug: 'posts', entryId: 'e1', fields: ['image'], state: 'live' }
const template: MediaReference = { kind: 'entry_template', seedSlug: 'posts', templateId: 't1' }
const avatar: MediaReference = { kind: 'avatar', userId: 'u1' }

function referencesOf(entries: Record<string, MediaReference[]>): ReadonlyMap<string, readonly MediaReference[]> {
  return new Map(Object.entries(entries))
}

describe('mediaUsageToken', () => {
  it('returns 64 lowercase hex characters', async () => {
    const token = await mediaUsageToken(referencesOf({ 'a.png': [liveEntry] }), ['a.png'])

    expect(token).toMatch(MEDIA_USAGE_TOKEN_PATTERN)
  })

  it('returns the same token whatever the order of keys and of each key references', async () => {
    const first = await mediaUsageToken(referencesOf({ 'a.png': [liveEntry, template], 'b.png': [avatar] }), ['a.png', 'b.png'])
    const second = await mediaUsageToken(referencesOf({ 'b.png': [avatar], 'a.png': [template, liveEntry] }), ['b.png', 'a.png'])

    expect(second).toBe(first)
  })

  it('ignores keys of the selection without references and keys outside the selection', async () => {
    const base = await mediaUsageToken(referencesOf({ 'a.png': [liveEntry] }), ['a.png'])

    const withUnusedKey = await mediaUsageToken(referencesOf({ 'a.png': [liveEntry] }), ['a.png', 'unused.png'])
    const withOutsideKey = await mediaUsageToken(referencesOf({ 'a.png': [liveEntry], 'other.png': [avatar] }), ['a.png'])

    expect(withUnusedKey).toBe(base)
    expect(withOutsideKey).toBe(base)
  })

  it('gives the same token when the same entry holds the file in different fields', async () => {
    const inImage = await mediaUsageToken(referencesOf({ 'a.png': [liveEntry] }), ['a.png'])

    const inBody = await mediaUsageToken(referencesOf({ 'a.png': [{ ...liveEntry, fields: ['body', 'image'] }] }), ['a.png'])

    expect(inBody).toBe(inImage)
  })

  it('gives a different token for an added source, a removed source and a live to trash change', async () => {
    const base = await mediaUsageToken(referencesOf({ 'a.png': [liveEntry, template] }), ['a.png'])

    const added = await mediaUsageToken(referencesOf({ 'a.png': [liveEntry, template, avatar] }), ['a.png'])
    const removed = await mediaUsageToken(referencesOf({ 'a.png': [liveEntry] }), ['a.png'])
    const trashed = await mediaUsageToken(referencesOf({ 'a.png': [{ ...liveEntry, state: 'trash' }, template] }), ['a.png'])

    expect(new Set([base, added, removed, trashed]).size).toBe(4)
  })
})
