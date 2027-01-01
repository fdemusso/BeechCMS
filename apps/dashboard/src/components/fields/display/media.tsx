// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Field Renderer Display per tipo `file`: renderizza come immagine solo se
 * `fileOptions.accept === 'image'`; altrimenti mostra icona generica senza
 * effettuare richieste HTTP verso l'URL.
 */
import { File as FileIcon } from '@/components/icons'
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { resolveFileOptions } from "@beechcms/core"
import { displayAssetUrl, displayAssetUrls, isAssetListBranch } from "../asset-urls"
import type { FieldDisplayProps } from "../types"

/**
 * Renders `file`-type fields. Shows up to 3 thumbnails (plus a "+N" overflow badge) for
 * asset-list branches, or a single thumbnail otherwise. Images are only rendered via
 * `<AvatarImage>` when `fileOptions.accept === 'image'`; other file kinds show a generic
 * icon to avoid firing HTTP requests against non-image URLs.
 */
export function MediaDisplay({ branch, value }: FieldDisplayProps) {
  if (value == null || value === "") {
    return <div className="text-muted-foreground">-</div>
  }

  const { accept } = resolveFileOptions(branch)
  const renderAsImage = accept === "image"

  if (isAssetListBranch(branch)) {
    const urls = displayAssetUrls(value)
    if (!urls.length) {
      return <div className="text-muted-foreground">-</div>
    }
    return (
      <div className="flex items-center gap-1">
        {urls.slice(0, 3).map((url) =>
          renderAsImage ? (
            <Avatar
              key={url}
              className="size-10 shrink-0 rounded-control border border-input bg-muted"
            >
              <AvatarImage src={url} alt="" className="object-cover" />
              <AvatarFallback className="rounded-control bg-muted">
                <FileIcon className="size-5 text-muted-foreground" />
              </AvatarFallback>
            </Avatar>
          ) : (
            <div
              key={url}
              className="flex size-10 items-center justify-center rounded-control border border-input bg-muted"
            >
              <FileIcon className="size-5 text-muted-foreground" />
            </div>
          )
        )}
        {urls.length > 3 ? (
          <span className="text-xs text-muted-foreground">+{urls.length - 3}</span>
        ) : null}
      </div>
    )
  }

  const url = displayAssetUrl(value)
  if (!url) {
    return <div className="text-muted-foreground">-</div>
  }

  if (!renderAsImage) {
    return (
      <div
        className="flex size-10 items-center justify-center rounded-control border border-input bg-muted"
        title={url}
      >
        <FileIcon className="size-5 text-muted-foreground" />
      </div>
    )
  }

  return (
    <Avatar className="size-10 shrink-0 rounded-control border border-input bg-muted">
      <AvatarImage src={url} alt="" className="object-cover" />
      <AvatarFallback className="rounded-control bg-muted">
        <FileIcon className="size-5 text-muted-foreground" />
      </AvatarFallback>
    </Avatar>
  )
}
