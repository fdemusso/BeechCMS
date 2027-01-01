// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ContentEntry } from "@/lib/dynamic-columns"

/** What names an entry in a short list: its first text that is not blank, else its id. */
export function entryTitle(entry: ContentEntry): string {
  const text = Object.values(entry.data).find((value) => typeof value === "string" && value.trim() !== "")
  return typeof text === "string" ? text : entry.id
}

const IMAGE_EXTENSIONS = /\.(jpg|jpeg|png|webp|gif|avif|svg)(\?.*)?$/i

/** The first value of the entry that is a link or names an image file. */
export function entryImageUrl(entry: ContentEntry): string | null {
  for (const value of Object.values(entry.data)) {
    if (typeof value === "string" && (value.startsWith("http") || IMAGE_EXTENSIONS.test(value))) return value
  }
  return null
}
