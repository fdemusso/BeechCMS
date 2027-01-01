// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import type { Editor } from "@tiptap/react"
import type { ImageUploadStatus } from "../image-uploads"

/** The upload behind an image, by its address. The status is null for an image that was already stored. */
export function useImageUpload(editor: Editor, src: string): { uploadStatus: ImageUploadStatus | null; retryUpload: () => void } {
  const { uploads } = editor.storage.image
  const uploadStatus = React.useSyncExternalStore(uploads.subscribe, () => uploads.statusOf(src))
  const retryUpload = React.useCallback(() => uploads.retry(src), [uploads, src])
  return { uploadStatus, retryUpload }
}
