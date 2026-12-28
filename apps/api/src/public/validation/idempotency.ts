// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { canonicalStringify, resolveClassification, sha256hex } from '@beechcms/core'
import type { IPrivacyService, Seed } from '@beechcms/core'

/** Age after which an unfinished reservation counts as abandoned and the same request may take it over. */
export const IDEMPOTENCY_STALE_SECONDS = 60

/** `Retry-After` of a request that finds the first one still unfinished. */
export const IDEMPOTENCY_RETRY_AFTER_SECONDS = 1

export function parseIdempotencyKey(rawValue: string | undefined): string | null {
  if (!rawValue) return null
  const key = rawValue.trim()
  if (!key || key.length > 128) return null
  return key
}

type FingerprintInput = {
  seedSlug: string
  statusValue: unknown
  slug: string | null
  data: Record<string, unknown>
}

/** `data` without the repeater row ids minted for this attempt, which a retry of the same request cannot repeat. */
export function withoutMintedRowIds(data: Record<string, unknown>, minted: ReadonlySet<unknown>): Record<string, unknown> {
  const strip = (row: unknown): unknown => {
    if (row === null || typeof row !== 'object' || !minted.has((row as Record<string, unknown>)._id)) return row
    const { _id, ...fields } = row as Record<string, unknown>
    return fields
  }
  return Object.fromEntries(Object.entries(data).map(([alias, value]) => [alias, Array.isArray(value) ? value.map(strip) : value]))
}

// Keys are sorted at every depth: JSON branches keep the client's member order through sanitizing,
// and a retry with the same meaning must hit the same fingerprint.
export function buildRequestFingerprint(input: FingerprintInput): Promise<string> {
  return sha256hex(canonicalStringify({ seedSlug: input.seedSlug, statusValue: input.statusValue, slug: input.slug, data: input.data }))
}

/**
 * The fingerprint as stored. A plain digest of a short protected value can be guessed offline, so a submission that
 * carries one is fingerprinted with the keyed hash that already protects its blind index.
 */
export async function buildStoredFingerprint(seed: Seed, input: FingerprintInput, privacyService: IPrivacyService): Promise<string> {
  const fingerprint = await buildRequestFingerprint(input)
  const carriesProtected = seed.branches.some(
    (branch) => Object.hasOwn(input.data, branch.alias) && resolveClassification(branch).storage !== 'plain',
  )
  return carriesProtected ? privacyService.hash(fingerprint) : fingerprint
}

/** What a stored record keeps of the first response. The rest is rebuilt from the retry, whose fingerprint proves it equal. */
export interface IdempotentEntry {
  id: string
  slug: string
}

export function parseIdempotentEntry(stored: string): IdempotentEntry | null {
  try {
    const { id, slug } = JSON.parse(stored) as Partial<IdempotentEntry>
    return typeof id === 'string' && typeof slug === 'string' ? { id, slug } : null
  } catch {
    return null
  }
}
