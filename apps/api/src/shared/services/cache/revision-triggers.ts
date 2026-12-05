// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { generateRevisionTable, generateRevisionTriggers, revisionTriggerSentinelScope } from '@beechcms/core'
import type { IContentRevisionRepository, ISeedRegistry } from '@beechcms/core'
import { schemaFingerprintOf } from '../../utils/schema-fingerprint'

let installs = new WeakMap<ISeedRegistry, Promise<void>>()
let warned = false

async function install(repository: IContentRevisionRepository, registry: ISeedRegistry): Promise<void> {
  const sentinel = revisionTriggerSentinelScope(await schemaFingerprintOf(registry))
  if ((await repository.read([sentinel])).has(sentinel)) return
  const statements = [generateRevisionTable(), ...registry.all().flatMap(generateRevisionTriggers)]
  await repository.install(statements, sentinel)
}

/**
 * Makes sure every registered seed has its revision triggers. Seeds created through the Botanical Engine get
 * them with their tables; this covers seeds created before the public read cache existed, and any seed whose
 * definition changed. Idempotent, and a no-op once the sentinel for the current schema exists.
 *
 * Runs at most once per registry build per isolate. It never throws: until it succeeds the public read cache
 * sees no sentinel and reads without caching, so a failure here costs speed, never freshness.
 */
export function ensureRevisionTriggers(repository: IContentRevisionRepository, registry: ISeedRegistry): Promise<void> {
  const existing = installs.get(registry)
  if (existing) return existing
  const pending = install(repository, registry).catch((error: unknown) => {
    if (warned) return
    warned = true
    console.warn('[BeechCMS] Could not install the content revision triggers; public reads will skip the edge cache until they exist.', error)
  })
  installs.set(registry, pending)
  return pending
}

/** Test seam: forget which registries were reconciled and re-arm the warning. */
export function __resetRevisionTriggers(): void {
  installs = new WeakMap()
  warned = false
}
