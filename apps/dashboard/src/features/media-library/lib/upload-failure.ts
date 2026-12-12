// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isMimeAccepted } from "@beechcms/core"
import { MediaUploadError } from "@/lib/upload"
import type { MediaLibraryConstraint } from "./media-picker"

export type MediaUploadFailure =
  | "empty" | "type_not_allowed" | "not_accepted" | "too_large" | "content_refused" | "folder_gone" | "storage" | "unknown"

/** Refusals known before any request: an empty file, a type outside the upload allowlist, or outside a picker's field. */
export function precheckUpload(
  file: Pick<File, "size" | "type">,
  constraint?: MediaLibraryConstraint,
): MediaUploadFailure | null {
  if (file.size === 0) return "empty"
  if (!isMimeAccepted(file.type, "any")) return "type_not_allowed"
  if (constraint && !isMimeAccepted(file.type, constraint.accept)) return "not_accepted"
  if (constraint && file.size > constraint.maxBytes) return "too_large"
  return null
}

/** Maps a failed `uploadMediaFile` to the reason shown on its row. */
export function classifyUploadFailure(error: unknown): MediaUploadFailure {
  if (!(error instanceof MediaUploadError)) return "unknown"
  // Type is prechecked and the body is well formed, so size is the only presign refusal left.
  if (error.stage === "presign" && error.status === 400) return "too_large"
  if (error.stage === "storage") return "storage"
  if (error.stage === "confirm" && error.status === 404 && error.code === "media_folder_not_found") return "folder_gone"
  if (error.stage === "confirm" && error.status === 400) return "content_refused"
  return "unknown"
}
