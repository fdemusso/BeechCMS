// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Seed } from '../engine/types.js'

/** Where an entry holds a file. `trash`: the entry row is trashed. `draft`: only its unpublished draft holds it. */
export type MediaEntryReferenceState = 'live' | 'draft' | 'trash'

export type MediaReference =
  | {
      kind: 'entry'
      seedSlug: string
      entryId: string
      /** Branch aliases holding the file, in seed definition order, deduplicated across live row and draft. */
      fields: string[]
      state: MediaEntryReferenceState
    }
  | { kind: 'entry_template'; seedSlug: string; templateId: string }
  | { kind: 'avatar'; userId: string }

export interface MediaUsageIndex {
  /**
   * Every referenced storage key (decoded, as in `media_objects.key`) mapped to its references, one per source.
   * A key absent from the map is referenced by nothing BeechCMS stores.
   */
  readonly references: ReadonlyMap<string, readonly MediaReference[]>
}

export interface IMediaUsageRepository {
  /**
   * The single detection of media usage (feature brief §2 rule 5): every read, delete and purge decision uses it.
   * Covers live, draft and trashed entries of active and soft-deleted seeds, entry templates (sealed values
   * included) and profile pictures. Never under-reports: a value it cannot read rejects the whole scan.
   *
   * A caching implementation may answer from a recent scan; `fresh` forces a new one and is required before any
   * destructive decision.
   */
  scan(options?: { fresh?: boolean }): Promise<MediaUsageIndex>

  /**
   * Display-name values of the given entries of `seed`, keyed by entry id. Live and trashed rows are read.
   * Values are decoded: decrypted when the display branch is `encrypt`-classified. An entry is absent when its
   * row does not exist, when the display branch is hash-classified or missing, or when its value cannot be
   * decrypted. Titles are labels, never a usage decision, so this method never rejects for a value. Never cached.
   */
  readEntryTitles(seed: Seed, entryIds: readonly string[]): Promise<ReadonlyMap<string, unknown>>
}
