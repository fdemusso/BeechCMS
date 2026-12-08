// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { IEntryTemplateRepository } from '@beechcms/core'
import { extractMediaKeysFromValue } from '../utils/media-utils'

export type EntryTemplateValuesSource = Pick<IEntryTemplateRepository, 'listAllStoredValues'>

/**
 * `keys` minus every key an entry template still references, in the original order.
 * Used by purge cascades before they delete objects; never by explicit deletes.
 *
 * Sealed (`{ enc }`) values are skipped. A failed read rejects, so callers delete nothing.
 */
export async function withoutEntryTemplateMedia(
  keys: string[],
  templates: EntryTemplateValuesSource,
  cdnUrl?: string,
): Promise<string[]> {
  if (keys.length === 0) return []

  const heldKeys = new Set<string>()
  for (const storedValues of await templates.listAllStoredValues()) {
    for (const envelope of Object.values(storedValues)) {
      if (!('v' in envelope)) continue
      for (const key of extractMediaKeysFromValue(envelope.v, cdnUrl)) heldKeys.add(key)
    }
  }

  return keys.filter(key => !heldKeys.has(key))
}
