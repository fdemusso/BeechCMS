// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Branch } from "@beechcms/core"

/** True when the branch stores a list of assets (either `multiple: true` or the legacy `asset-list` format flag). */
export function isAssetListBranch(branch: Pick<Branch, "type" | "multiple" | "format">): boolean {
  return branch.type === "file" && (branch.multiple === true || branch.format === "asset-list")
}

/**
 * The URLs a list field shows, without duplicates. Each item may be a URL or an object with a `url`; anything else
 * is dropped. Unlike {@link parseAssetListValue} it shows what is stored, even a URL the editor would refuse.
 */
export function displayAssetUrls(value: unknown): string[] {
  const values = Array.isArray(value) ? value : [value]
  const urls = values
    .map((item) => {
      if (typeof item === "string") return item.trim()
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const candidate = (item as Record<string, unknown>).url
        return typeof candidate === "string" ? candidate.trim() : ""
      }
      return ""
    })
    .filter((item) => item.length > 0)
  return [...new Set(urls)]
}

/** The URL a single-file field shows, or null when it is blank or not a string. */
export function displayAssetUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

/** The last path segment of a URL, decoded; the whole URL when it has none. */
export function fileNameOf(url: string): string {
  const lastSegment = url.split(/[?#]/)[0].split("/").pop() ?? ""
  try {
    return decodeURIComponent(lastSegment) || url
  } catch {
    return lastSegment || url
  }
}

/** Accepts valid HTTP, HTTPS, and relative media URLs; rejects non-HTTP(S) protocols like ftp:, javascript:, data:. */
export function isValidMediaUrl(value: string): boolean {
  if (typeof value !== "string") return false
  const trimmed = value.trim()
  if (!trimmed) return false
  try {
    const baseUrl = typeof window !== "undefined" ? window.location.origin : "http://localhost"
    const parsed = new URL(trimmed, baseUrl)
    return parsed.protocol === "https:" || parsed.protocol === "http:"
  } catch {
    return false
  }
}

/** Best-effort JSON.parse; returns the original string unchanged if it isn't valid JSON. */
function parseJsonString(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

/** Returns `value` trimmed if it's a valid media URL string, otherwise `null`. */
function normalizeUrl(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return isValidMediaUrl(trimmed) ? trimmed : null
}

/**
 * Normalizes a stored asset-list value into a deduplicated array of valid
 * media URLs. Tolerates the value being a JSON string, a single item instead of
 * an array, or a list of `{ url }` objects instead of plain strings;
 * anything that doesn't resolve to a valid media URL is silently dropped.
 */
export function parseAssetListValue(value: unknown): string[] {
  const input = typeof value === "string" ? parseJsonString(value) : value
  const values = Array.isArray(input) ? input : [input]
  const urls: string[] = []

  for (const item of values) {
    if (item == null) continue
    const direct = normalizeUrl(item)
    if (direct) {
      urls.push(direct)
      continue
    }
    if (typeof item === "object" && item !== null && !Array.isArray(item)) {
      const itemObj = item as Record<string, unknown>
      const rawUrl = Object.hasOwn(itemObj, "url") ? itemObj.url : undefined
      const nested = normalizeUrl(rawUrl)
      if (nested) urls.push(nested)
    }
  }

  return [...new Set(urls)]
}

/** Appends `nextUrl` to `current` unless it's already present (no duplicate assets). */
export function appendUniqueUrl(current: string[], nextUrl: string): string[] {
  return current.includes(nextUrl) ? current : [...current, nextUrl]
}

/** Moves the item at `from` to index `to`, returning a new array; no-op if `to` is out of range or equal to `from`. */
export function moveItem(list: string[], from: number, to: number): string[] {
  if (to < 0 || to >= list.length || from === to) return list
  const copy = [...list]
  const [item] = copy.splice(from, 1)
  copy.splice(to, 0, item)
  return copy
}
