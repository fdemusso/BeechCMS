// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ContentRepository, Seed } from '@beechcms/core'

/** Ids per lookup, leaving room under D1's limit of 100 bound parameters for the other conditions. */
const LOOKUP_CHUNK = 90

/**
 * Whether every relation id in `data` names an entry an anonymous reader can reach: published, not in the trash,
 * of a Seed with `allowPublicRead`. Relation sub-fields do not exist, so only top-level Branches are read.
 */
export async function namesOnlyPublicTargets(
  seed: Seed,
  data: Record<string, unknown>,
  getSeed: (slug: string) => Seed | null,
  repository: ContentRepository,
): Promise<boolean> {
  for (const branch of seed.branches) {
    if (branch.type !== 'relation') continue
    const ids = [...new Set([data[branch.alias]].flat().filter((id): id is string => typeof id === 'string' && id !== ''))]
    if (ids.length === 0) continue

    const target = branch.targetSeed ? getSeed(branch.targetSeed) : null
    if (!target?.allowPublicRead) return false

    for (let start = 0; start < ids.length; start += LOOKUP_CHUNK) {
      const chunk = ids.slice(start, start + LOOKUP_CHUNK)
      const { items } = await repository.findMany(target, {
        filters: [{ column: 'id', type: 'system', conditions: [{ op: 'in', value: chunk }] }],
        status: 'published',
        // The id alone: no stored value is loaded or decrypted.
        fields: ['id'],
        pagination: { limit: chunk.length, offset: 0 },
      })
      if (items.length < chunk.length) return false
    }
  }
  return true
}
