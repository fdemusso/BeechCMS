// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

export type MediaLibraryViewMode = "grid" | "list"

const VIEW_MODE_STORAGE_KEY = "beech_media_library_view"

export function readMediaLibraryViewMode(): MediaLibraryViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "list" ? "list" : "grid"
  } catch {
    return "grid"
  }
}

export function writeMediaLibraryViewMode(mode: MediaLibraryViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode)
  } catch {
    // Storage can be blocked; the choice then lasts for the session only.
  }
}
