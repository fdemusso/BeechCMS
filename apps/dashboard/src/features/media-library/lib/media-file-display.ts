// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isTransformableMime, type MediaLibraryFile } from "@beechcms/core"

/** Thumbnail URL from the `thumbnail` transform preset, or null when the type cannot be transformed. */
export function mediaThumbnailUrl(file: Pick<MediaLibraryFile, "url" | "mimeType">): string | null {
  return isTransformableMime(file.mimeType) ? `${file.url}?preset=thumbnail` : null
}

const KB = 1024
const MB = KB * 1024
const GB = MB * 1024

function formatFixed(value: number, fractionDigits: number, locale: string): string {
  return new Intl.NumberFormat(locale, { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits }).format(value)
}

/** Locale-aware size: B, KB, MB, GB with the thresholds of the Settings storage tab. */
export function formatMediaBytes(bytes: number, locale: string): string {
  if (bytes < KB) return `${formatFixed(bytes, 0, locale)} B`
  if (bytes < MB) return `${formatFixed(bytes / KB, 1, locale)} KB`
  if (bytes < GB) return `${formatFixed(bytes / MB, 1, locale)} MB`
  return `${formatFixed(bytes / GB, 2, locale)} GB`
}

export const MEDIA_KEYS_DRAG_TYPE = "application/x-beech-media-keys"

/** True while the drag carries library keys (an internal move), never desktop files. */
export function hasDraggedMediaKeys(dataTransfer: Pick<DataTransfer, "types">): boolean {
  return Array.from(dataTransfer.types).includes(MEDIA_KEYS_DRAG_TYPE)
}

/** The keys a drag started with, or [] when the payload is missing or malformed. */
export function readDraggedMediaKeys(dataTransfer: Pick<DataTransfer, "getData">): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(dataTransfer.getData(MEDIA_KEYS_DRAG_TYPE))
    return Array.isArray(parsed) && parsed.every((key) => typeof key === "string") ? parsed : []
  } catch {
    return []
  }
}

/** Marks a drag as a library move of `keys`: tree rows and folder entries accept it. */
export function startMediaKeysDrag(dataTransfer: Pick<DataTransfer, "setData" | "effectAllowed">, keys: readonly string[]): void {
  dataTransfer.setData(MEDIA_KEYS_DRAG_TYPE, JSON.stringify(keys))
  dataTransfer.effectAllowed = "move"
}

/** The free allowance as a whole number of GB: a round figure of the plan, not a measurement. */
export function formatMediaAllowance(bytes: number, locale: string): string {
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(bytes / GB)} GB`
}
