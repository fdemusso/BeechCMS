// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { IMediaUsageRepository } from '@beechcms/core'

/**
 * `keys` minus every key the usage index still references, in the original order. Always scans fresh.
 * Call it after the purge has committed, so the purged rows no longer count. Rejects when the scan rejects;
 * callers then delete nothing.
 */
export async function withoutReferencedMedia(
  keys: string[],
  usage: Pick<IMediaUsageRepository, 'scan'>,
): Promise<string[]> {
  if (keys.length === 0) return []

  const { references } = await usage.scan({ fresh: true })
  return keys.filter(key => !references.has(key))
}
