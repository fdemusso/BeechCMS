// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { coverImageField, coverImageValue, type Branch } from "@beechcms/core"
import type { ContentEntry } from "@/lib/dynamic-columns"
import { isImageFileUrl } from "@/lib/file-accept"

/** What names an entry in a short list: its first text that is not blank, else its id. */
export function entryTitle(entry: ContentEntry): string {
  const text = Object.values(entry.data).find((value) => typeof value === "string" && value.trim() !== "")
  return typeof text === "string" ? text : entry.id
}

/** The value as the address of an image file, else null. A bare file name is text, not an address. */
function imageAddress(value: unknown): string | null {
  if (typeof value !== "string") return null
  const text = value.trim()
  return /^(https?:\/)?\//i.test(text) && isImageFileUrl(text) ? text : null
}

/**
 * The image that stands for the entry: the first filled field that holds one image, whose address may have no
 * extension, else the first value that is the address of an image file.
 */
export function entryImageUrl(entry: ContentEntry, branches: readonly Branch[]): string | null {
  for (const branch of branches) {
    if (!coverImageField(branch)) continue
    const value = coverImageValue(branch, entry.data[branch.alias])
    if (typeof value === "string" && value.trim() !== "") return value.trim()
  }
  for (const value of Object.values(entry.data)) {
    const address = imageAddress(value)
    if (address) return address
  }
  return null
}
