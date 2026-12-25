// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Seed } from '../engine/types.js'
import type { MediaPublicationOptions } from './media-access.js'

/** An entry whose public media references must be recomputed; `seq` identifies the write that marked it. */
export interface PendingMediaReference {
  scope: string
  entryId: string
  seq: number
}

/** The recomputed public references of one marked entry. */
export interface MediaReferenceUpdate extends PendingMediaReference {
  /** Files that public fields of the live entry reference; empty when the entry is gone, trashed or not public. */
  keys: readonly string[]
  /** Publication signature the keys were computed with. The update is dropped if the stored one changed since. */
  signature: string
}

/** How the index follows the current schema of one seed. */
export interface MediaReferenceScopePlan {
  scope: string
  /** Content table whose entries are all marked for a recompute. */
  table: string
  signature: string
  /** Drop the scope's public references at once, because a branch stopped being public. */
  revoke: boolean
}

/** Everything the index needs to match the current schema, applied as one atomic batch. */
export interface MediaReferenceRealignment {
  /** Idempotent trigger DDL. */
  statements: readonly string[]
  scopes: readonly MediaReferenceScopePlan[]
  /** Scopes of seeds that no longer exist: their references and marks are dropped. */
  removedScopes: readonly string[]
  /** Marker of the installed trigger set; older markers are replaced. Omitted by a partial realignment. */
  sentinel?: string
}

/**
 * The index of public media references: which stored files a public field of a live entry references, so the
 * media route can tell a public file from a private one with one indexed read. Writes mark entries through
 * database triggers; the index service recomputes the marked entries.
 */
export interface IMediaReferenceRepository {
  /** True while at least one public reference to `key` exists. */
  isPublic(key: string): Promise<boolean>

  /**
   * One registered file no public field references (the newest), or `null` when every registered file is public
   * or none is registered. The media route answers such a file only to a signed URL.
   */
  findPrivateFile(): Promise<{ key: string; mimeType: string } | null>

  /** Stored publication signature per scope, the trigger sentinel included. */
  readScopes(): Promise<ReadonlyMap<string, string>>

  realign(realignment: MediaReferenceRealignment): Promise<void>

  /** Up to `limit` marked entries, taken only from scopes that have a stored signature. */
  pending(limit: number): Promise<PendingMediaReference[]>

  /**
   * The values of `aliases` for the entries among `ids` the public API can return (stored, not trashed and,
   * when `publishedOnly`, published), by id.
   */
  readLiveValues(
    seed: Seed,
    aliases: readonly string[],
    ids: readonly string[],
    options: MediaPublicationOptions,
  ): Promise<ReadonlyMap<string, unknown[]>>

  /**
   * Replaces the references of each updated entry and clears its mark, atomically. An update whose entry was
   * written again meanwhile (`seq` moved), or whose scope signature changed, is left for the next recompute.
   * Returns how many marks were cleared.
   */
  commit(updates: readonly MediaReferenceUpdate[]): Promise<number>
}
