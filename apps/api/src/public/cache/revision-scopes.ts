// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { SITE_SETTINGS_SCOPE, seedRevisionScope } from '@beechcms/core'
import type { ISeedRegistry, Seed } from '@beechcms/core'
import { registryUsesLocalization } from '../localization/public-language'

const closures = new WeakMap<ISeedRegistry, Map<string, readonly string[]>>()

/**
 * Revision scopes a public read of `seed` depends on, sorted so equal sets compare equal.
 *
 * `?include` and relation filters pull rows of other seeds into the response, so the scopes are the seed
 * plus every seed reachable through relation branches. That is a superset of what one query touches, on
 * purpose: over-invalidating costs a cache miss, under-invalidating serves stale content. The site settings
 * join only when some seed is localized, since only then does a read depend on the language configuration.
 */
export function publicReadScopes(seed: Seed, registry: ISeedRegistry): readonly string[] {
  let bySeed = closures.get(registry)
  if (!bySeed) {
    bySeed = new Map()
    closures.set(registry, bySeed)
  }
  const known = bySeed.get(seed.slug)
  if (known) return known

  const visited = new Set<string>([seed.slug])
  const pending: Seed[] = [seed]
  for (let current = pending.pop(); current; current = pending.pop()) {
    for (const branch of current.branches) {
      if (branch.type !== 'relation' || !branch.targetSeed || visited.has(branch.targetSeed)) continue
      visited.add(branch.targetSeed)
      const target = registry.get(branch.targetSeed)
      if (target) pending.push(target)
    }
  }

  const scopes = [...visited].map(seedRevisionScope)
  if (registryUsesLocalization(registry)) scopes.push(SITE_SETTINGS_SCOPE)
  const sorted = scopes.sort()
  bySeed.set(seed.slug, sorted)
  return sorted
}
