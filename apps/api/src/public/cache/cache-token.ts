// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { languageCacheKey, type PublicLanguage } from '../localization/public-language'

/** Query parameter that carries the revision token in the edge-cache key. */
const REVISION_CACHE_PARAM = '__beech_rev'

/** 16 bytes of SHA-256 is far beyond any collision that matters for a cache key, and keeps URLs short. */
const TOKEN_BYTES = 16

/** Stable text of the revisions a read depends on: `scope=revision` pairs in scope order. A missing row is 0. */
export function revisionVector(scopes: readonly string[], revisions: ReadonlyMap<string, number>): string {
  return scopes.map((scope) => `${scope}=${revisions.get(scope) ?? 0}`).join('|')
}

/**
 * One token for everything that decides the body of a read besides the request URL and language: the schema
 * contract, whether drafts are hidden, and the revision of every scope the read depends on.
 */
export async function revisionToken(parts: { fingerprint: string; publishedOnly: boolean; vector: string }): Promise<string> {
  const text = `${parts.fingerprint}\n${parts.publishedOnly ? 'published' : 'all'}\n${parts.vector}`
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  let binary = ''
  for (const byte of digest.subarray(0, TOKEN_BYTES)) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Edge-cache key of a read: the language key plus the revision token, so a new revision is a new key. */
export function publicCacheKey(request: Request, language: PublicLanguage | undefined, token: string): Request {
  const url = new URL(languageCacheKey(request, language).url)
  url.searchParams.set(REVISION_CACHE_PARAM, token)
  return new Request(url.toString(), { method: 'GET' })
}

/** Strong validator derived from the token, so a conditional request needs no body and no repository read. */
export function etagOf(token: string): string {
  return `"${token}"`
}

/** True when an `If-None-Match` header lists `etag` (weak form and `*` included, per RFC 9110 §13.1.2). */
export function matchesEtag(ifNoneMatch: string | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false
  if (ifNoneMatch.trim() === '*') return true
  return ifNoneMatch
    .split(',')
    .map((candidate) => candidate.trim().replace(/^W\//, ''))
    .includes(etag)
}
