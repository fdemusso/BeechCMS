// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  MEDIA_LIBRARY_SEARCH_MAX,
  MEDIA_LIBRARY_SORTS,
  MEDIA_LIBRARY_TYPES,
  type MediaLibraryOrder,
  type MediaLibrarySort,
  type MediaLibraryType,
} from "@beechcms/core"

/** Where the browser is: the page binds it to the URL, the picker (Sprint 7) to local state. */
export interface MediaLibraryLocation {
  readonly folderId: string | null
  /** Trimmed search term; "" = no search. A search spans every folder. */
  readonly search: string
  readonly type: MediaLibraryType | null
  readonly sort: MediaLibrarySort
  readonly order: MediaLibraryOrder
  /** Only files nothing references, across every folder. */
  readonly unused: boolean
}

export const DEFAULT_MEDIA_LIBRARY_LOCATION: MediaLibraryLocation = {
  folderId: null, search: "", type: null, sort: "date", order: "desc", unused: false,
}

/** The six sort choices of the toolbar, in display order. */
export const MEDIA_LIBRARY_SORT_OPTIONS = [
  { sort: "date", order: "desc" }, { sort: "date", order: "asc" },
  { sort: "name", order: "asc" }, { sort: "name", order: "desc" },
  { sort: "size", order: "desc" }, { sort: "size", order: "asc" },
] as const satisfies readonly { sort: MediaLibrarySort; order: MediaLibraryOrder }[]

/** The order the server applies when a request names a sort but no order. */
function defaultOrderFor(sort: MediaLibrarySort): MediaLibraryOrder {
  return sort === "name" ? "asc" : "desc"
}

/** Reads `folder`, `q`, `type`, `unused`, `sort`, `order`. Unknown or malformed values fall back to the default; never throws. */
export function parseMediaLibraryLocation(params: URLSearchParams): MediaLibraryLocation {
  const folder = params.get("folder")
  const type = params.get("type")
  const sort = params.get("sort")
  const order = params.get("order")
  const resolvedSort = MEDIA_LIBRARY_SORTS.find((candidate) => candidate === sort) ?? DEFAULT_MEDIA_LIBRARY_LOCATION.sort
  return {
    folderId: folder === null || folder === "" || folder === "root" ? null : folder,
    search: (params.get("q") ?? "").trim().slice(0, MEDIA_LIBRARY_SEARCH_MAX),
    type: MEDIA_LIBRARY_TYPES.find((candidate) => candidate === type) ?? null,
    sort: resolvedSort,
    order: order === "asc" || order === "desc" ? order : defaultOrderFor(resolvedSort),
    unused: params.get("unused") === "true",
  }
}

/** The inverse; values equal to the default are omitted, so the bare page URL is the root. */
export function toMediaLibrarySearchParams(location: MediaLibraryLocation): URLSearchParams {
  const params = new URLSearchParams()
  if (location.folderId !== null) params.set("folder", location.folderId)
  if (location.search !== "") params.set("q", location.search)
  if (location.type !== null) params.set("type", location.type)
  if (location.unused) params.set("unused", "true")
  if (location.sort !== DEFAULT_MEDIA_LIBRARY_LOCATION.sort) params.set("sort", location.sort)
  if (location.order !== defaultOrderFor(location.sort)) params.set("order", location.order)
  return params
}

/** True when a search, a type or `unused` is active: the listing then spans folders and hides folder entries. */
export function isFilteredLocation(location: MediaLibraryLocation): boolean {
  return location.search !== "" || location.type !== null || location.unused
}
