// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTolerantSeedRegistry, defineSeed, revisionTriggerSentinelScope } from '@beechcms/core'
import type { IContentRevisionRepository, ISeedRegistry, Seed } from '@beechcms/core'
import { schemaFingerprintOf } from '../../shared/utils/schema-fingerprint'
import { resolvePublicReadCacheKey } from './resolve-cache-key'

const posts: Seed = defineSeed({ slug: 'posts', label: 'Posts', displayNameAlias: 'title', branches: [{ id: 'br_01', alias: 'title', label: 'Title', type: 'text' }] })

/** Stand-in for the D1 reader: the unit tier may fake storage (Rule 0.1), the integration tier may not. */
class StaticRevisions implements IContentRevisionRepository {
  reads = 0
  failing = false
  constructor(public rows: Map<string, number>) {}

  async read(scopes: readonly string[]): Promise<ReadonlyMap<string, number>> {
    this.reads += 1
    if (this.failing) throw new Error('D1 unavailable')
    return new Map(scopes.filter((scope) => this.rows.has(scope)).map((scope) => [scope, this.rows.get(scope)!]))
  }

  async install(): Promise<void> {}
}

async function installedRevisions(registry: ISeedRegistry, postsRevision: number): Promise<StaticRevisions> {
  const sentinel = revisionTriggerSentinelScope(await schemaFingerprintOf(registry))
  return new StaticRevisions(new Map([[sentinel, 1], ['seed:posts', postsRevision]]))
}

describe('resolvePublicReadCacheKey', () => {
  let registry: ISeedRegistry
  const request = new Request('https://cms.test/api/v1/public/posts')
  const resolve = (revisions: IContentRevisionRepository, publishedOnly = true) =>
    resolvePublicReadCacheKey({ request, language: undefined, seed: posts, registry, revisions, publishedOnly })

  beforeEach(() => {
    registry = createTolerantSeedRegistry([posts]).registry
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('reads the seed revisions and the sentinel in one round trip', async () => {
    const revisions = await installedRevisions(registry, 1)

    await resolve(revisions)

    expect(revisions.reads).toBe(1)
  })

  it('gives the same key and ETag while no revision changes', async () => {
    const revisions = await installedRevisions(registry, 3)

    const first = await resolve(revisions)
    const second = await resolve(revisions)

    expect(first?.key.url).toBe(second?.key.url)
    expect(first?.etag).toBe(second?.etag)
  })

  it('gives a new key and ETag once the seed revision moves', async () => {
    const revisions = await installedRevisions(registry, 3)
    const before = await resolve(revisions)

    revisions.rows.set('seed:posts', 4)
    const after = await resolve(revisions)

    expect(after?.key.url).not.toBe(before?.key.url)
    expect(after?.etag).not.toBe(before?.etag)
  })

  it('gives a different key when drafts are visible', async () => {
    const revisions = await installedRevisions(registry, 3)

    const hidden = await resolve(revisions, true)
    const visible = await resolve(revisions, false)

    expect(visible?.key.url).not.toBe(hidden?.key.url)
  })

  it('returns null while the revision triggers are not installed, so nothing is cached under a blind key', async () => {
    const revisions = new StaticRevisions(new Map([['seed:posts', 3]]))

    const result = await resolve(revisions)

    expect(result).toBeNull()
  })

  it('reuses the last known revision when the read fails after one succeeded', async () => {
    const revisions = await installedRevisions(registry, 3)
    const healthy = await resolve(revisions)

    revisions.failing = true
    const degraded = await resolve(revisions)

    expect(degraded?.key.url).toBe(healthy?.key.url)
    expect(degraded?.etag).toBe(healthy?.etag)
  })

  it('returns null when the read fails and no revision was ever seen', async () => {
    const revisions = await installedRevisions(registry, 3)
    revisions.failing = true

    const result = await resolve(revisions)

    expect(result).toBeNull()
  })

  it('does not carry a last known revision across repositories', async () => {
    const first = await installedRevisions(registry, 3)
    await resolve(first)
    const second = await installedRevisions(registry, 3)
    second.failing = true

    const result = await resolve(second)

    expect(result).toBeNull()
  })
})
