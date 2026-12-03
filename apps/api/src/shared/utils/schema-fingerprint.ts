// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { computeSchemaFingerprint } from '@beechcms/core'
import type { ISeedRegistry } from '@beechcms/core'

export const fingerprintCache = new WeakMap<ISeedRegistry, string>()

/** Fingerprint of the registry's schema contract, computed once per registry build. */
export async function schemaFingerprintOf(registry: ISeedRegistry): Promise<string> {
  let fingerprint = fingerprintCache.get(registry)
  if (!fingerprint) {
    fingerprint = await computeSchemaFingerprint(registry.all())
    fingerprintCache.set(registry, fingerprint)
  }
  return fingerprint
}
