// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { revisionTriggerSentinelScope } from '@beechcms/core'
import type { IContentRevisionRepository, ISeedRegistry, Seed } from '@beechcms/core'
import { schemaFingerprintOf } from '../../shared/utils/schema-fingerprint'
import type { PublicLanguage } from '../localization/public-language'
import { etagOf, publicCacheKey, revisionToken, revisionVector } from './cache-token'
import { publicReadScopes } from './revision-scopes'

export type PublicReadCacheKey = { readonly key: Request; readonly etag: string }

/** Last revision vector this isolate saw per read shape, kept so a failing revision read can still be answered. */
const lastKnownVectors = new WeakMap<IContentRevisionRepository, Map<string, string>>()

function memoryOf(repository: IContentRevisionRepository): Map<string, string> {
  let memory = lastKnownVectors.get(repository)
  if (!memory) {
    memory = new Map()
    lastKnownVectors.set(repository, memory)
  }
  return memory
}

type ResolveInput = {
  readonly request: Request
  readonly language: PublicLanguage | undefined
  readonly seed: Seed
  readonly registry: ISeedRegistry
  readonly revisions: IContentRevisionRepository
  readonly publishedOnly: boolean
}

/**
 * Cache key and ETag of a public read, or `null` when the read must not use the edge cache.
 *
 * The key changes whenever any seed the read depends on is written, so a stored entry is valid by
 * construction and nothing ever has to be purged. `null` means:
 * - the revision triggers are not installed yet (a database upgraded a moment ago): serving from a cache
 *   whose key cannot see writes would be stale, so the read goes straight to the repository;
 * - the revision read failed and this isolate has never seen a revision for this read shape.
 *
 * When the revision read fails but the isolate has seen one, that vector is reused (stale-if-error), the
 * same rule the seed registry applies to its version token: an edge hit keeps working through a D1 incident.
 */
export async function resolvePublicReadCacheKey(input: ResolveInput): Promise<PublicReadCacheKey | null> {
  const { request, language, seed, registry, revisions, publishedOnly } = input
  const fingerprint = await schemaFingerprintOf(registry)
  const scopes = publicReadScopes(seed, registry)
  const sentinel = revisionTriggerSentinelScope(fingerprint)
  const shape = `${fingerprint}|${publishedOnly}|${scopes.join(',')}`
  const memory = memoryOf(revisions)

  let vector: string
  try {
    const read = await revisions.read([...scopes, sentinel])
    if (!read.has(sentinel)) return null
    vector = revisionVector(scopes, read)
    memory.set(shape, vector)
  } catch (error) {
    const remembered = memory.get(shape)
    if (remembered === undefined) {
      console.warn('[BeechCMS] Public read cache bypassed: revision read failed and no earlier revision is known.', error)
      return null
    }
    console.warn('[BeechCMS] Public read cache served from the last known revision: revision read failed.', error)
    vector = remembered
  }

  const token = await revisionToken({ fingerprint, publishedOnly, vector })
  return { key: publicCacheKey(request, language, token), etag: etagOf(token) }
}
