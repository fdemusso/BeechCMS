// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import type { MediaLibraryFile, MediaLibraryType } from "@beechcms/core"
import { Document, DocumentText, Gallery, Music, VideoPlay } from "@/components/icons"
import { cn } from "@/lib/utils"
import { mediaThumbnailUrl } from "../lib/media-file-display"

export const MEDIA_TYPE_ICONS: Record<MediaLibraryType, typeof Gallery> = {
  image: Gallery,
  video: VideoPlay,
  audio: Music,
  document: DocumentText,
  other: Document,
}

export interface MediaFileThumbnailProps {
  readonly file: Pick<MediaLibraryFile, "url" | "mimeType" | "type">
  readonly className?: string
}

/** The transformed thumbnail, or the type icon when the type cannot be transformed or the image fails to load. */
export function MediaFileThumbnail({ file, className }: MediaFileThumbnailProps) {
  const [failed, setFailed] = useState(false)
  const thumbnailUrl = mediaThumbnailUrl(file)
  const Icon = MEDIA_TYPE_ICONS[file.type]

  return (
    <div className={cn("flex items-center justify-center overflow-hidden bg-muted", className)}>
      {thumbnailUrl !== null && !failed ? (
        <img
          src={thumbnailUrl}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <Icon className="size-1/3 text-muted-foreground" />
      )}
    </div>
  )
}
