// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { MEDIA_LIBRARY_ERRORS, type MediaFilesInUseResponse } from "@beechcms/core"
import { isApiError } from "@/lib/http/api-error"

/** The `media_*` code of a library refusal (`{ error: 'media_…' }`), or null. */
export function mediaErrorCode(error: unknown): string | null {
  const code = isApiError(error) ? error.data?.error : undefined
  return typeof code === "string" && code.startsWith("media_") ? code : null
}

/** The in-use refusal of a delete (409 media_file_in_use), or null. */
export function readInUseRefusal(error: unknown): MediaFilesInUseResponse | null {
  if (mediaErrorCode(error) !== MEDIA_LIBRARY_ERRORS.FILE_IN_USE || !isApiError(error)) return null
  const { usageToken, files } = error.data as { usageToken?: unknown; files?: unknown }
  if (typeof usageToken !== "string" || !Array.isArray(files)) return null
  return error.data as unknown as MediaFilesInUseResponse
}

/** The keys named by a 403 media_delete_forbidden or 404 media_file_not_found refusal, else []. */
export function readRefusedKeys(error: unknown): readonly string[] {
  const code = mediaErrorCode(error)
  if (code !== MEDIA_LIBRARY_ERRORS.DELETE_FORBIDDEN && code !== MEDIA_LIBRARY_ERRORS.FILE_NOT_FOUND) return []
  const keys = isApiError(error) ? (error.data as { keys?: unknown } | null)?.keys : undefined
  return Array.isArray(keys) && keys.every((key) => typeof key === "string") ? keys : []
}
