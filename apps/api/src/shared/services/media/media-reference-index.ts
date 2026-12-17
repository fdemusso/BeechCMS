// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Keeps the index of public media references (`media_public_references`) in step with content and schema.
 * Database triggers mark every written entry; this service recomputes marked entries (`drainMediaReferences`)
 * and realigns the index when the set of public media fields of a seed changes (`ensureMediaReferenceIndex`).
 *
 * @see docs/features/media-engine.md#who-can-read-a-file
 */
import {
  generateMediaReferenceTables,
  generateMediaReferenceTriggers,
  mediaPublicationNarrowed,
  mediaPublicationSignature,
  mediaReferenceScope,
  mediaReferenceTriggerSentinel,
  publicMediaBranches,
  seedSlugOfMediaReferenceScope,
  tableName,
} from '@beechcms/core'
import type {
  IMediaReferenceRepository,
  ISeedRegistry,
  MediaPublicationOptions,
  MediaReferenceScopePlan,
  MediaReferenceUpdate,
  PendingMediaReference,
  Seed,
} from '@beechcms/core'
import { schemaFingerprintOf } from '../../utils/schema-fingerprint'
import { extractMediaKeysFromValue } from '../../utils/media-utils'

/** Marked entries recomputed per round: one IN list per seed stays well under D1's bound-parameter limit. */
const DRAIN_BATCH_SIZE = 50
/** Rounds per drain after a write; the cron drains the rest of a large backlog (an import, a schema change). */
export const DRAIN_MAX_ROUNDS = 20

let realignments = new WeakMap<ISeedRegistry, Promise<void>>()
let warned = false

function planFor(seed: Seed, stored: ReadonlyMap<string, string>, options: MediaPublicationOptions): MediaReferenceScopePlan | null {
  const scope = mediaReferenceScope(seed.slug)
  const signature = mediaPublicationSignature(seed, options)
  const previous = stored.get(scope)
  if (previous === signature) return null
  // A narrowed seed loses its public references now; waiting for the recompute would keep them public meanwhile.
  const revoke = signature === '' || (previous !== undefined && mediaPublicationNarrowed(previous, signature))
  return { scope, table: tableName(seed), signature, revoke }
}

async function realign(repository: IMediaReferenceRepository, registry: ISeedRegistry, options: MediaPublicationOptions): Promise<void> {
  const seeds = registry.all()
  const sentinel = mediaReferenceTriggerSentinel(await schemaFingerprintOf(registry))
  const stored = await repository.readScopes()
  const plans = seeds.flatMap((seed) => planFor(seed, stored, options) ?? [])
  const liveScopes = new Set(seeds.map((seed) => mediaReferenceScope(seed.slug)))
  const removedScopes = [...stored.keys()].filter((scope) => seedSlugOfMediaReferenceScope(scope) !== null && !liveScopes.has(scope))
  const installed = stored.has(sentinel)
  if (installed && plans.length === 0 && removedScopes.length === 0) return

  const tables = installed ? [] : generateMediaReferenceTables()
  try {
    const statements = installed ? [] : [...tables, ...seeds.flatMap(generateMediaReferenceTriggers)]
    await repository.realign({ statements, scopes: plans, removedScopes, sentinel })
  } catch (error) {
    // One broken seed (a registered seed whose table is missing) must not keep every other seed's files private:
    // realign seed by seed, and record the sentinel only once all of them succeeded.
    let complete = true
    for (const seed of seeds) {
      const plan = plans.find((candidate) => candidate.scope === mediaReferenceScope(seed.slug))
      try {
        await repository.realign({
          statements: installed ? [] : [...tables, ...generateMediaReferenceTriggers(seed)],
          scopes: plan ? [plan] : [],
          removedScopes: [],
        })
      } catch (seedError) {
        complete = false
        console.warn(`[BeechCMS] Could not index the public files of seed '${seed.slug}'; they stay private until it succeeds.`, seedError)
      }
    }
    if (!complete) throw error
    await repository.realign({ statements: [], scopes: [], removedScopes, sentinel })
  }
}

/**
 * Makes the index follow the current schema: installs the marking triggers on every seed, marks every entry of a
 * seed whose public media fields changed for a recompute (dropping its public references first when a field
 * stopped being public), and forgets seeds that no longer exist. A no-op once the stored state matches.
 *
 * Runs at most once per registry build per isolate. It never throws: until it succeeds the affected files stay
 * private (fail closed), and the next registry build tries again.
 */
export function ensureMediaReferenceIndex(
  repository: IMediaReferenceRepository,
  registry: ISeedRegistry,
  options: MediaPublicationOptions,
): Promise<void> {
  const existing = realignments.get(registry)
  if (existing) return existing
  const pending = realign(repository, registry, options).catch((error: unknown) => {
    // Forget this attempt so the next request retries instead of serving a stale index for the isolate's life.
    realignments.delete(registry)
    if (warned) return
    warned = true
    console.warn('[BeechCMS] Could not realign the public media reference index; affected files stay private until it succeeds.', error)
  })
  realignments.set(registry, pending)
  return pending
}

export interface MediaReferenceDrainDependencies {
  repository: IMediaReferenceRepository
  registry: ISeedRegistry
  publication: MediaPublicationOptions
  /** `MEDIA_CDN_URL`, so URLs stored in its form are recognized too. */
  cdnUrl?: string
}

async function recompute(
  { repository, registry, publication, cdnUrl }: MediaReferenceDrainDependencies,
  pending: readonly PendingMediaReference[],
): Promise<MediaReferenceUpdate[]> {
  const byScope = new Map<string, PendingMediaReference[]>()
  for (const mark of pending) byScope.set(mark.scope, [...(byScope.get(mark.scope) ?? []), mark])

  const updates: MediaReferenceUpdate[] = []
  for (const [scope, marks] of byScope) {
    const slug = seedSlugOfMediaReferenceScope(scope)
    const seed = slug === null ? undefined : registry.get(slug)
    // A scope this registry does not know belongs to a dropped seed (the realignment clears it) or to a seed
    // created after this registry was built (the next drain, with a fresh registry, handles it).
    if (!seed) continue
    const signature = mediaPublicationSignature(seed, publication)
    const aliases = publicMediaBranches(seed).map((branch) => branch.alias)
    const values = await repository.readLiveValues(seed, aliases, marks.map((mark) => mark.entryId), publication)
    for (const mark of marks) {
      updates.push({ ...mark, signature, keys: extractMediaKeysFromValue(values.get(mark.entryId) ?? [], cdnUrl) })
    }
  }
  return updates
}

/**
 * Recomputes the public references of marked entries, up to `maxRounds` batches. Stops early when nothing is
 * left or when a round clears nothing (its updates were all superseded by newer writes or a schema change).
 */
export async function drainMediaReferences(dependencies: MediaReferenceDrainDependencies, maxRounds = DRAIN_MAX_ROUNDS): Promise<void> {
  for (let round = 0; round < maxRounds; round++) {
    const pending = await dependencies.repository.pending(DRAIN_BATCH_SIZE)
    if (pending.length === 0) return
    const cleared = await dependencies.repository.commit(await recompute(dependencies, pending))
    if (cleared === 0 || pending.length < DRAIN_BATCH_SIZE) return
  }
}

/** Test seam: forget which registries were realigned and re-arm the warning. */
export function __resetMediaReferenceIndex(): void {
  realignments = new WeakMap()
  warned = false
}

/** How the public API of this deployment selects entries (`PUBLIC_PUBLISHED_ONLY`, on unless set to `'false'`). */
export function mediaPublicationOf(env: { PUBLIC_PUBLISHED_ONLY?: string } | undefined): MediaPublicationOptions {
  // An app run without bindings (a unit-tier app) has no env: the default applies.
  return { publishedOnly: env?.PUBLIC_PUBLISHED_ONLY !== 'false' }
}
