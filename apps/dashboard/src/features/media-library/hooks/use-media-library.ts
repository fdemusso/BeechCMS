// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { isApiError } from "@/lib/http/api-error"
import {
  createMediaFolder,
  deleteMediaFiles,
  deleteMediaFolder,
  fetchMediaFileUsage,
  fetchMediaFiles,
  fetchMediaFolders,
  moveMediaFiles,
  renameMediaFile,
  updateMediaFolder,
} from "../api/media-library.api"
import { MEDIA_LIBRARY_QUERY_KEYS } from "../consts/media-library.keys"
import type { MediaLibraryLocation } from "../lib/media-library-location"
import type { MediaLibraryConstraint } from "../lib/media-picker"

/** Same budget as the app-wide query default (one retry). */
const MAX_RETRIES = 1

export function useMediaFolders() {
  return useQuery({
    queryKey: MEDIA_LIBRARY_QUERY_KEYS.folders(),
    queryFn: fetchMediaFolders,
    staleTime: 30_000,
  })
}

/** Pages of the current location. A deleted folder (404) or a denial (403) is not worth retrying. */
export function useMediaFiles(location: MediaLibraryLocation, constraint?: MediaLibraryConstraint) {
  return useInfiniteQuery({
    queryKey: MEDIA_LIBRARY_QUERY_KEYS.files(location, constraint),
    queryFn: ({ pageParam }) => fetchMediaFiles(location, pageParam, constraint),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    retry: (failureCount, error) =>
      !(isApiError(error) && (error.status === 404 || error.status === 403)) && failureCount < MAX_RETRIES,
  })
}

/** Where a file is used. A gone file (404), a denial (403) or an unreadable scan (503) is not worth retrying. */
export function useMediaFileUsage(key: string | null) {
  return useQuery({
    queryKey: MEDIA_LIBRARY_QUERY_KEYS.usage(key ?? ""),
    queryFn: () => fetchMediaFileUsage(key as string),
    enabled: key !== null,
    staleTime: 30_000,
    retry: (failureCount, error) =>
      !(isApiError(error) && [403, 404, 503].includes(error.status)) && failureCount < MAX_RETRIES,
  })
}

/** Folder counts and listings change together, so every write refreshes the whole library cache. */
function useLibraryMutation<TVariables, TResult>(mutationFn: (variables: TVariables) => Promise<TResult>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSettled: () => queryClient.invalidateQueries({ queryKey: MEDIA_LIBRARY_QUERY_KEYS.all }),
  })
}

export function useCreateMediaFolder() {
  return useLibraryMutation((input: { name: string; parentId: string | null }) => createMediaFolder(input))
}

export function useUpdateMediaFolder() {
  return useLibraryMutation(
    ({ folderId, patch }: { folderId: string; patch: { name?: string; parentId?: string | null } }) =>
      updateMediaFolder(folderId, patch),
  )
}

export function useDeleteMediaFolder() {
  return useLibraryMutation((folderId: string) => deleteMediaFolder(folderId))
}

export function useRenameMediaFile() {
  return useLibraryMutation(({ key, displayName }: { key: string; displayName: string | null }) =>
    renameMediaFile(key, displayName),
  )
}

export function useDeleteMediaFiles() {
  return useLibraryMutation(({ keys, confirmUsage }: { keys: readonly string[]; confirmUsage: string | null }) =>
    deleteMediaFiles(keys, confirmUsage),
  )
}

export function useMoveMediaFiles() {
  return useLibraryMutation(({ keys, folderId }: { keys: readonly string[]; folderId: string | null }) =>
    moveMediaFiles(keys, folderId),
  )
}
