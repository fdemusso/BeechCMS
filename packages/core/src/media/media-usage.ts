// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { sha256hex } from '../engine/privacy/policies.js'
import type { MediaEntryReferenceState, MediaReference } from './media-usage.repository.js'

/** SHA-256 hex digest acknowledging one exact usage of a selection. */
export const MEDIA_USAGE_TOKEN_PATTERN = /^[0-9a-f]{64}$/

export interface MediaUsageField { alias: string; label: string }

export type MediaUsageSource =
  | {
      kind: 'entry'
      seedSlug: string
      seedLabel: string
      entryId: string
      /** Display name as the dashboard shows it; null when unreadable, hidden or not a string. */
      title: string | null
      fields: MediaUsageField[]
      state: MediaEntryReferenceState
    }
  | { kind: 'entry_template'; seedSlug: string; seedLabel: string; templateId: string; name: string | null }
  | { kind: 'avatar'; userId: string; name: string | null }

export interface MediaUsageReport {
  key: string
  /** Every reference, readable or not: sources.length + hiddenCount. */
  total: number
  sources: MediaUsageSource[]
  /** References in seeds the actor may not read (entries and templates): counted, never named. */
  hiddenCount: number
}

export interface MediaDeleteFailure {
  key: string
  /** not_tracked: no row any more. lookup: the row read failed. storage: the object delete failed (row and
   *  counter unchanged). cache_purge: the object is gone but its CDN purge was not queued (row and counter
   *  unchanged, so a retry queues it again). tracking: the object is gone but the row or the counter update failed. */
  reason: 'not_tracked' | 'lookup' | 'storage' | 'cache_purge' | 'tracking'
}

export interface MediaFilesDeleteResponse {
  deleted: string[]
  failed: MediaDeleteFailure[]
  totalBytes: number
  fileCount: number
}

export interface MediaFilesInUseResponse {
  error: 'media_file_in_use'
  files: MediaUsageReport[]
  usageToken: string
}

function referenceIdentity(reference: MediaReference): string {
  switch (reference.kind) {
    case 'entry':
      return `entry:${reference.seedSlug}:${reference.entryId}:${reference.state}`
    case 'entry_template':
      return `entry_template:${reference.seedSlug}:${reference.templateId}`
    case 'avatar':
      return `avatar:${reference.userId}`
  }
}

/**
 * Digest of the references of every key in `keys` that has any, in `references`. Order of `keys` and of the
 * references does not matter; fields do not count (moving a file between fields of the same entry breaks nothing new).
 */
export function mediaUsageToken(
  references: ReadonlyMap<string, readonly MediaReference[]>,
  keys: readonly string[],
): Promise<string> {
  const usedKeys = [...new Set(keys)].filter((key) => references.has(key)).sort()
  const identitiesByKey = usedKeys.map((key) => [key, (references.get(key) ?? []).map(referenceIdentity).sort()])
  return sha256hex(JSON.stringify(identitiesByKey))
}
