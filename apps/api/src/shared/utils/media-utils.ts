// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Media utils: estrazione chiavi R2 dal data di un'entry.
 * Usato alla cancellazione entry per eliminare i file associati da R2.
 *
 * @see docs/media-engine.md
 */
import type { BranchType, Seed } from '@beechcms/core'

/** Pattern per estrarre la chiave R2 da URL in formato /api/media/KEY */
const MEDIA_URL_PATTERN = /\/api\/media\/([^?#\s"'`<>()[\]{}]+)/
const MEDIA_URL_GLOBAL_PATTERN = /\/api\/media\/([^?#\s"'`<>()[\]{}]+)/g

/**
 * Branch types whose value can hold `/api/media/…` URLs.
 * `richtext` stays out on purpose: including it would change the purge of existing seeds.
 */
export const MEDIA_BEARING_BRANCH_TYPES: ReadonlySet<BranchType> = new Set<BranchType>([
  'file',
  'json',
  'repeater',
  'group',
])

/** Decodes a key taken from a URL path, or `null` when it is not valid percent-encoding. */
export function safeDecodeKey(rawKey: string): string | null {
  try {
    return decodeURIComponent(rawKey)
  } catch {
    return null
  }
}

/** Strips path traversal and every character a storage key never holds. */
export function sanitizeStorageKey(rawKey: string): string {
  let key = rawKey
  while (/\.\.[/\\]/.test(key)) {
    key = key.replace(/\.\.[/\\]/g, '')
  }
  while (key.includes('..')) {
    key = key.replace(/\.\./g, '')
  }
  key = key.replace(/^[/]+/, '')
  return key.replace(/[^a-zA-Z0-9._\-/]/g, '')
}

/**
 * Estrae la chiave R2 da un URL di media.
 * Es: "https://x.com/api/media/1739123456-avatar.png" → "1739123456-avatar.png"
 *
 * @param mediaUrl - URL completo o path (es. /api/media/123-foto.png)
 * @returns Chiave R2 o null se l'URL non è valido
 */
export function extractMediaKey(mediaUrl: string): string | null {
  const urlStr = String(mediaUrl)

  const match = MEDIA_URL_PATTERN.exec(urlStr)
  return match ? safeDecodeKey(match[1]) : null
}

/**
 * Attraversa ricorsivamente un valore (stringa, array, oggetto) e raccoglie
 * tutte le chiavi R2 trovate in stringhe che matchano /api/media/KEY.
 */
function collectMediaKeysRecursive(value: unknown, collectedKeys: Set<string>): void {
  if (typeof value === 'string') {
    // Legacy compat: campi json/file possono contenere JSON serializzato.
    try {
      const parsed = JSON.parse(value) as unknown
      if (parsed !== value && typeof parsed === 'object' && parsed !== null) {
        collectMediaKeysRecursive(parsed, collectedKeys)
        return
      }
    } catch {
      // ignore
    }

    for (const match of value.matchAll(MEDIA_URL_GLOBAL_PATTERN)) {
      const key = safeDecodeKey(match[1])
      if (key) collectedKeys.add(key)
    }

    const singleKey = extractMediaKey(value)
    if (singleKey) {
      collectedKeys.add(singleKey)
    }
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectMediaKeysRecursive(item, collectedKeys)
    return
  }
  if (value != null && typeof value === 'object') {
    for (const nestedValue of Object.values(value)) {
      collectMediaKeysRecursive(nestedValue, collectedKeys)
    }
  }
}

/**
 * Estrae tutte le chiavi R2 dal data di un'entry.
 * Cerca nei campi `file` (stringa URL), `json` (array/oggetto con URL), `repeater` (array di record) e `group` (oggetto).
 * Il data è in formato DB o deserializzato (chiavi = branch alias).
 *
 * @param seed - Schema del tipo di contenuto
 * @param entryData - Payload (chiavi = branch alias)
 * @returns Array di chiavi R2 uniche da eliminare
 */
export function extractMediaKeysFromData(
  seed: Seed,
  entryData: Record<string, unknown>
): string[] {
  const r2Keys = new Set<string>()
  for (const branch of seed.branches) {
    if (!MEDIA_BEARING_BRANCH_TYPES.has(branch.type)) continue
    const fieldValue = Object.hasOwn(entryData, branch.alias) ? entryData[branch.alias] : undefined
    if (fieldValue == null) continue
    collectMediaKeysRecursive(fieldValue, r2Keys)
  }
  return [...r2Keys]
}

/** Every R2 key referenced anywhere inside `value` (strings, JSON strings, arrays, objects), deduplicated. */
export function extractMediaKeysFromValue(value: unknown): string[] {
  const r2Keys = new Set<string>()
  collectMediaKeysRecursive(value, r2Keys)
  return [...r2Keys]
}

// A media URL served by this Worker, inside any text (JSON, HTML, rich text): an optional origin, `/api/media/`,
// the encoded key and an optional query. Without an origin the path must not continue a longer URL, so another
// host's `/api/media/` path is never taken for ours.
const WORKER_MEDIA_URL = /(?:(https?:\/\/[A-Za-z0-9.-]+(?::\d+)?)|(?<![\w.:/%-]))\/api\/media\/([^?#\s"'`<>()[\]{}\\]+)(?:\?([^#\s"'`<>\\]*))?/g

/**
 * Rewrites the query of every media URL served by this Worker inside `text`. An absolute URL counts only when its
 * origin is one of `origins`; any other host is left untouched. `rewrite` receives the sanitized storage key and
 * the current query, and returns the new one. The text is returned unchanged when it holds no such URL.
 */
export async function rewriteWorkerMediaUrls(
  text: string,
  origins: ReadonlySet<string>,
  rewrite: (key: string, query: URLSearchParams) => Promise<URLSearchParams> | URLSearchParams,
): Promise<string> {
  if (!text.includes('/api/media/')) return text
  let result = ''
  let last = 0
  for (const match of text.matchAll(WORKER_MEDIA_URL)) {
    const [whole, origin, encodedKey, query] = match
    if (origin !== undefined && !origins.has(origin.toLowerCase())) continue
    const decoded = safeDecodeKey(encodedKey)
    const key = decoded === null ? '' : sanitizeStorageKey(decoded)
    if (!key) continue
    const next = (await rewrite(key, new URLSearchParams(query ?? ''))).toString()
    result += text.slice(last, match.index) + `${origin ?? ''}/api/media/${encodedKey}${next ? `?${next}` : ''}`
    last = match.index + whole.length
  }
  return last === 0 ? text : result + text.slice(last)
}
