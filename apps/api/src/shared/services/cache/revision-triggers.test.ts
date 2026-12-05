// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTolerantSeedRegistry, defineSeed, generateRevisionTriggers, revisionTriggerSentinelScope } from '@beechcms/core'
import type { IContentRevisionRepository, ISeedRegistry } from '@beechcms/core'
import { schemaFingerprintOf } from '../../utils/schema-fingerprint'
import { __resetRevisionTriggers, ensureRevisionTriggers } from './revision-triggers'

const name = { id: 'br_01', alias: 'name', label: 'Name', type: 'text' } as const
const authors = defineSeed({ slug: 'authors', label: 'Authors', displayNameAlias: 'name', branches: [name] })
const notes = defineSeed({ slug: 'notes', label: 'Notes', displayNameAlias: 'name', branches: [name] })

class RecordingRevisions implements IContentRevisionRepository {
  installed: Array<{ statements: readonly string[]; sentinel: string }> = []
  sentinels = new Set<string>()
  failing = false

  async read(scopes: readonly string[]): Promise<ReadonlyMap<string, number>> {
    if (this.failing) throw new Error('no such table: content_revisions')
    return new Map(scopes.filter((scope) => this.sentinels.has(scope)).map((scope) => [scope, 1]))
  }

  async install(statements: readonly string[], sentinel: string): Promise<void> {
    if (this.failing) throw new Error('D1 unavailable')
    this.installed.push({ statements, sentinel })
    this.sentinels.add(sentinel)
  }
}

describe('ensureRevisionTriggers', () => {
  let registry: ISeedRegistry

  beforeEach(() => {
    __resetRevisionTriggers()
    registry = createTolerantSeedRegistry([authors, notes]).registry
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('installs the table and the triggers of every seed, then records the sentinel of this schema', async () => {
    const revisions = new RecordingRevisions()

    await ensureRevisionTriggers(revisions, registry)

    const [call] = revisions.installed
    expect(call.sentinel).toBe(revisionTriggerSentinelScope(await schemaFingerprintOf(registry)))
    expect(call.statements[0]).toContain('CREATE TABLE IF NOT EXISTS content_revisions')
    expect(call.statements).toEqual(expect.arrayContaining([...generateRevisionTriggers(authors), ...generateRevisionTriggers(notes)]))
  })

  it('does nothing when the sentinel for this schema already exists', async () => {
    const revisions = new RecordingRevisions()
    revisions.sentinels.add(revisionTriggerSentinelScope(await schemaFingerprintOf(registry)))

    await ensureRevisionTriggers(revisions, registry)

    expect(revisions.installed).toEqual([])
  })

  it('runs once per registry, however many requests ask', async () => {
    const revisions = new RecordingRevisions()

    await Promise.all([ensureRevisionTriggers(revisions, registry), ensureRevisionTriggers(revisions, registry)])
    await ensureRevisionTriggers(revisions, registry)

    expect(revisions.installed).toHaveLength(1)
  })

  it('installs again for a changed schema, because the sentinel names the schema fingerprint', async () => {
    const revisions = new RecordingRevisions()
    await ensureRevisionTriggers(revisions, registry)
    const changed = createTolerantSeedRegistry([authors, notes, defineSeed({ slug: 'tags', label: 'Tags', displayNameAlias: 'name', branches: [name] })]).registry

    await ensureRevisionTriggers(revisions, changed)

    expect(revisions.installed).toHaveLength(2)
  })

  it('never throws, so a database that is not migrated yet cannot break a request', async () => {
    const revisions = new RecordingRevisions()
    revisions.failing = true

    await expect(ensureRevisionTriggers(revisions, registry)).resolves.toBeUndefined()
  })

  it('warns once per isolate, not on every registry rebuild', async () => {
    const revisions = new RecordingRevisions()
    revisions.failing = true

    await ensureRevisionTriggers(revisions, registry)
    await ensureRevisionTriggers(revisions, createTolerantSeedRegistry([authors]).registry)

    expect(console.warn).toHaveBeenCalledTimes(1)
  })
})
