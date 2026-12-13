// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import type { MediaLibraryFile } from "@beechcms/core"
import { MEDIA_TYPE_ICONS } from "./media-file-thumbnail"

/**
 * The file itself for an image, a video or an audio file; the type icon for anything else and when the file fails
 * to load. A PDF is never framed: `/api/media/*` answers `X-Frame-Options: DENY`.
 */
export function MediaFilePreview({
  file,
  onDimensions,
}: {
  readonly file: MediaLibraryFile
  /** Reports the pixel size once an image or video has loaded; never called for other types. */
  readonly onDimensions?: (width: number, height: number) => void
}) {
  const [failed, setFailed] = useState(false)

  if (!failed && file.type === "image") {
    return (
      <img
        src={file.url}
        alt=""
        onLoad={(event) => onDimensions?.(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)}
        onError={() => setFailed(true)}
        className="max-h-72 w-full rounded-lg bg-muted object-contain"
      />
    )
  }
  if (!failed && file.type === "video") {
    return (
      <video
        controls
        preload="metadata"
        src={file.url}
        onLoadedMetadata={(event) => onDimensions?.(event.currentTarget.videoWidth, event.currentTarget.videoHeight)}
        onError={() => setFailed(true)}
        className="max-h-72 w-full rounded-lg bg-muted"
      />
    )
  }
  if (!failed && file.type === "audio") {
    return <audio controls preload="metadata" src={file.url} onError={() => setFailed(true)} className="w-full" />
  }

  const Icon = MEDIA_TYPE_ICONS[file.type]
  return (
    <div className="flex h-40 items-center justify-center rounded-lg bg-muted">
      <Icon className="size-12 text-muted-foreground" />
    </div>
  )
}
