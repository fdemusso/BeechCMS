// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { InferResponseType } from "hono/client"
import { rpc } from "@/lib/rpc"
import {
  MEDIA_LIBRARY_ALL_FOLDERS,
  type MediaFilesDeleteResponse,
  type MediaFilesLookupResponse,
  type MediaFolder,
  type MediaLibraryFile,
  type MediaLibraryFilesResponse,
  type MediaUsageReport,
} from "@beechcms/core"
import { MEDIA_LIBRARY_PAGE_SIZE } from "../consts/media-library.keys"
import type { MediaLibraryLocation } from "../lib/media-library-location"
import type { MediaLibraryConstraint } from "../lib/media-picker"

const media = () => rpc.api["media-library"]

export async function fetchMediaFolders(): Promise<MediaFolder[]> {
  const response = await media().folders.$get()
  return (await response.json()).folders
}

export async function fetchMediaFiles(
  location: MediaLibraryLocation,
  cursor: string | null,
  constraint?: MediaLibraryConstraint,
): Promise<MediaLibraryFilesResponse> {
  const response = await media().files.$get({
    query: {
      folder: location.allFolders ? MEDIA_LIBRARY_ALL_FOLDERS : (location.folderId ?? "root"),
      ...(location.search !== "" && { q: location.search }),
      ...(location.type !== null && { type: location.type }),
      ...(location.unused && { unused: "true" }),
      ...(constraint && { maxBytes: String(constraint.maxBytes) }),
      ...(constraint && constraint.accept !== "any" && { accept: constraint.accept }),
      sort: location.sort,
      order: location.order,
      limit: String(MEDIA_LIBRARY_PAGE_SIZE),
      ...(cursor !== null && { cursor }),
    },
  })
  return (await response.json()) as MediaLibraryFilesResponse
}

export async function createMediaFolder(input: { name: string; parentId: string | null }): Promise<MediaFolder> {
  const response = await media().folders.$post({ json: input })
  return (await response.json()) as MediaFolder
}

export async function updateMediaFolder(
  folderId: string,
  patch: { name?: string; parentId?: string | null },
): Promise<MediaFolder> {
  const response = await media().folders[":folderId"].$patch({ param: { folderId }, json: patch })
  return (await response.json()) as MediaFolder
}

export async function deleteMediaFolder(folderId: string): Promise<void> {
  await media().folders[":folderId"].$delete({ param: { folderId } })
}

/** `hc` puts a path parameter in the URL as given, so the key is encoded here. */
export async function renameMediaFile(key: string, displayName: string | null): Promise<MediaLibraryFile> {
  const response = await media().files[":key"].$patch({ param: { key: encodeURIComponent(key) }, json: { displayName } })
  return (await response.json()) as MediaLibraryFile
}

export async function moveMediaFiles(keys: readonly string[], folderId: string | null): Promise<{ moved: number }> {
  const response = await media().files.move.$post({ json: { keys: [...keys], folderId } })
  return response.json()
}

export async function fetchMediaFileUsage(key: string): Promise<MediaUsageReport> {
  const response = await media().files[":key"].usage.$get({ param: { key: encodeURIComponent(key) } })
  return (await response.json()) as MediaUsageReport
}

/** Which of the keys still exist; a missing key is not an error. */
export async function lookupMediaFiles(keys: readonly string[]): Promise<MediaFilesLookupResponse> {
  const response = await media().files.lookup.$post({ json: { keys: [...keys] } })
  return (await response.json()) as MediaFilesLookupResponse
}

/** Throws ApiError on refusal; a 409 carries MediaFilesInUseResponse in `error.data`. */
export async function deleteMediaFiles(keys: readonly string[], confirmUsage: string | null): Promise<MediaFilesDeleteResponse> {
  const response = await media().files.delete.$post({ json: { keys: [...keys], confirmUsage } })
  return (await response.json()) as MediaFilesDeleteResponse
}

export type StorageUsage = InferResponseType<typeof rpc.api.settings.storage.$get>

/** The meter facts of GET /api/settings/storage (view_analytics@*). */
export async function fetchStorageUsage(): Promise<StorageUsage> {
  const response = await rpc.api.settings.storage.$get()
  return response.json()
}
