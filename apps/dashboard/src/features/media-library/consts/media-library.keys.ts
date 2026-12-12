// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { MediaLibraryLocation } from "../lib/media-library-location"
import type { MediaLibraryConstraint } from "../lib/media-picker"

export const MEDIA_LIBRARY_QUERY_KEYS = {
  all: ["media-library"] as const,
  folders: () => [...MEDIA_LIBRARY_QUERY_KEYS.all, "folders"] as const,
  files: (location: MediaLibraryLocation, constraint?: MediaLibraryConstraint) =>
    [...MEDIA_LIBRARY_QUERY_KEYS.all, "files", location, constraint ?? null] as const,
  usage: (key: string) => [...MEDIA_LIBRARY_QUERY_KEYS.all, "usage", key] as const,
  storage: () => [...MEDIA_LIBRARY_QUERY_KEYS.all, "storage"] as const,
} as const

/** Files per listing page; the server default and the bulk limit. */
export const MEDIA_LIBRARY_PAGE_SIZE = 50
