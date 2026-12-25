// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Context } from 'hono'
import { GLOBAL_SCOPE, hasPermission, mediaUsageToken } from '@beechcms/core'
import type { MediaUsageIndex, MediaUsageReport } from '@beechcms/core'
import { resolveEffectivePermissions } from '../rbac/effective-permissions'
import type { AppEnv } from '../../types'
import { buildMediaUsageReports } from './media-usage-report'
import { deleteMediaObjects, type MediaObjectDeleteOutcome } from './upload'

export type MediaDeletionResult =
  | { ok: false; reason: 'not-found'; keys: string[] }
  | { ok: false; reason: 'forbidden'; keys: string[] }
  | { ok: false; reason: 'usage-unavailable' }
  | { ok: false; reason: 'in-use'; files: MediaUsageReport[]; usageToken: string }
  | { ok: true; outcomes: MediaObjectDeleteOutcome[]; forcedKeys: string[] }

/**
 * The one deletion path for media (brief rule 6): every route that deletes files calls it.
 * Validates the selection as a whole (existence, then ownership, then fresh usage) before touching storage.
 * `acknowledgedUsageToken` is the `usageToken` of an earlier in-use refusal, or null.
 */
export async function deleteMediaFiles(
  context: Context<AppEnv>,
  keys: readonly string[],
  acknowledgedUsageToken: string | null,
): Promise<MediaDeletionResult> {
  const actorId = context.get('jwtPayload').sub

  const trackedFiles = await context.get('mediaLibraryRepository').getFiles(keys)
  const trackedKeys = new Set(trackedFiles.map((file) => file.key))
  const missingKeys = keys.filter((key) => !trackedKeys.has(key))
  if (missingKeys.length > 0) return { ok: false, reason: 'not-found', keys: missingKeys }

  const ownedKeys = new Set(trackedFiles.filter((file) => file.uploadedBy === actorId).map((file) => file.key))
  const foreignKeys = keys.filter((key) => !ownedKeys.has(key))
  if (foreignKeys.length > 0) {
    // Owners pay no permission read; only a foreign file needs the global grant.
    const effective = await resolveEffectivePermissions(context)
    if (!hasPermission(effective, 'media:delete_any', GLOBAL_SCOPE)) {
      return { ok: false, reason: 'forbidden', keys: foreignKeys }
    }
  }

  let index: MediaUsageIndex
  try {
    index = await context.get('mediaUsageRepository').scan({ fresh: true })
  } catch (error) {
    // Unknown is never unused.
    console.error('Media usage scan failed; refusing to delete', error)
    return { ok: false, reason: 'usage-unavailable' }
  }

  const usedKeys = keys.filter((key) => index.references.has(key))
  if (usedKeys.length > 0) {
    // This fresh read is both the check and the re-read before deletion.
    const usageToken = await mediaUsageToken(index.references, keys)
    if (usageToken !== acknowledgedUsageToken) {
      return { ok: false, reason: 'in-use', files: await buildMediaUsageReports(context, index, usedKeys), usageToken }
    }
  }

  const outcomes = await deleteMediaObjects(context, keys)
  return { ok: true, outcomes, forcedKeys: usedKeys }
}
