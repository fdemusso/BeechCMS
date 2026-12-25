// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { Branch, BranchType, Seed } from '../engine/types.js'
import { isBranchVisibleToPublic } from '../engine/privacy/policies.js'

/**
 * Who may read a stored file. A file has no permissions of its own: it inherits them from the fields that
 * reference it. It is public while a public field of a live entry in a publicly readable seed references it,
 * and private otherwise. A private file is readable only through a short-lived signed URL, which the
 * authenticated API hands to callers that were already allowed to read the entry holding it.
 *
 * @see docs/features/media-engine.md#who-can-read-a-file
 */

/** Exhaustive on purpose: a new branch type does not compile until someone decides whether it can hold a media URL. */
const CARRIES_MEDIA: Record<BranchType, boolean> = {
  file: true,
  richtext: true,
  json: true,
  repeater: true,
  group: true,
  text: false,
  number: false,
  boolean: false,
  date: false,
  tags: false,
  relation: false,
}

/**
 * Branch types whose value can hold a media URL: a file, or a URL embedded in rich text, JSON, a group or repeater rows.
 * The only such list: who may read a file, where a file is used and what a purge deletes all follow it.
 */
export const MEDIA_CARRYING_BRANCH_TYPES: ReadonlySet<BranchType> = new Set(
  (Object.keys(CARRIES_MEDIA) as BranchType[]).filter((type) => CARRIES_MEDIA[type]),
)

/**
 * The branches of `seed` whose media URLs an anonymous caller of the public API receives. Empty when the seed is
 * not publicly readable. A masked branch is left out: its value reaches the public as a mask, never as a URL.
 */
export function publicMediaBranches(seed: Seed): Branch[] {
  if (seed.allowPublicRead !== true) return []
  return seed.branches.filter((branch) =>
    MEDIA_CARRYING_BRANCH_TYPES.has(branch.type) &&
    isBranchVisibleToPublic(branch) &&
    branch.policies?.visibility !== 'masked')
}

/** How the public API selects entries, which decides which entries can make a file public. */
export interface MediaPublicationOptions {
  /** The public API returns only `status = 'published'` entries (`PUBLIC_PUBLISHED_ONLY`, on by default). */
  publishedOnly: boolean
}

/**
 * What makes the files of `seed` public, as a comparable string: which entries count (published only, or any)
 * and the sorted aliases of its public media branches. Empty when the seed has none. The reference index stores
 * it per seed and recomputes the seed whenever it changes.
 */
export function mediaPublicationSignature(seed: Seed, options: MediaPublicationOptions): string {
  const aliases = publicMediaBranches(seed).map((branch) => branch.alias).sort()
  if (aliases.length === 0) return ''
  return `${options.publishedOnly ? 'published' : 'any'}:${aliases.join(',')}`
}

function parseSignature(signature: string): { publishedOnly: boolean; aliases: Set<string> } {
  const [entries, aliases = ''] = signature.split(':')
  return { publishedOnly: entries === 'published', aliases: new Set(aliases.split(',')) }
}

/**
 * True when moving from the `previous` to the `next` signature can make a public file private: a branch stopped
 * being public, or unpublished entries stopped counting. Such a change must drop the seed's public references at
 * once instead of waiting for the recompute.
 */
export function mediaPublicationNarrowed(previous: string, next: string): boolean {
  if (previous === '') return false
  if (next === '') return true
  const before = parseSignature(previous)
  const after = parseSignature(next)
  if (after.publishedOnly && !before.publishedOnly) return true
  return [...before.aliases].some((alias) => !after.aliases.has(alias))
}

/** Query parameter that carries the expiry (unix seconds) of a signed media URL. */
export const MEDIA_URL_EXPIRES_PARAM = 'exp'
/** Query parameter that carries the signature of a signed media URL. */
export const MEDIA_URL_SIGNATURE_PARAM = 'sig'
/** Query parameter that carries the id of the signing key that signed a media URL. */
export const MEDIA_URL_KEY_ID_PARAM = 'kid'
/** Most signing keys that may be valid at once: the one that signs, plus the ones still being retired. */
export const MEDIA_SIGNING_KEYS_MAX = 3

/**
 * Longest lifetime, in seconds, a grant may be minted for. A webhook or an email leaves the API and cannot be
 * refreshed, so its grants are minted for this long; every other grant is short-lived. The serve route refuses a
 * grant that expires later than this plus one signing window.
 */
export const MEDIA_GRANT_MAX_TTL_SECONDS = 24 * 60 * 60

/** The three query parameters that make a media URL a short-lived read grant. */
export interface MediaUrlSignature {
  /** Id of the signing key; the signature covers it. */
  kid: string
  exp: string
  sig: string
}

/**
 * Mints and checks the short-lived read grants of private files. Only the authenticated API mints them, for
 * callers that already passed the access checks on the content holding the file.
 */
export interface IMediaUrlSigner {
  /**
   * A grant to read `key`, valid for a bounded time. Grants minted in the same time window are identical. Without
   * `ttlSeconds` it lives between 15 and 30 minutes; with it, at least that long (capped at
   * `MEDIA_GRANT_MAX_TTL_SECONDS`) and at most one signing window more.
   */
  sign(key: string, options?: { ttlSeconds?: number }): Promise<MediaUrlSignature>
  /**
   * Seconds the grant has left, or `null` when it was not minted for `key`, has expired, or names a key that is
   * not configured any more.
   */
  remainingSeconds(key: string, signature: Partial<MediaUrlSignature>): Promise<number | null>
}
