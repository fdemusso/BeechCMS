// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Field Renderer Edit per tipo `file`: tre vie d'ingresso (link, upload, "Choose from library").
 * - URL esterno: validazione HTTPS + verifica render immagine (campi immagine) o estensione ammessa (altri).
 * - File locale: upload su R2 via POST /api/upload e salvataggio URL ritornato.
 * - Libreria: il picker iniettato dal contesto restituisce gli URL dei file scelti.
 * - Asset list: quando il branch e multiplo, gestisce lista ordinabile di URL.
 * Rispetta `fileOptions.accept` in anteprime, upload e link, e rifiuta upload oltre `maxSize`.
 */
import * as React from "react"
import { useTranslation } from "react-i18next"
import { MAX_ASSET_LIST_ITEMS } from "@beechcms/core"
import { ArrowDown, ArrowUp, File as FileIcon, Gallery, Loader as Loader2, Upload, X } from '@/components/icons'
import { fileInputAccept, isImageFileUrl } from "@/lib/file-accept"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { useFieldsConfig } from "../context"
import { fileNameOf } from "../asset-urls"
import type { FieldEditProps } from "../types"
import { useMediaEdit } from "./use-media-edit"

/** Link to a non-image file, shown where an image preview would be. */
function FileChip({ url, className }: { readonly url: string; readonly className?: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={cn("flex min-w-0 items-center gap-2 text-sm", className)}
    >
      <FileIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{fileNameOf(url)}</span>
    </a>
  )
}

/**
 * Editor for `file` typed fields (see module doc above for the URL/upload/
 * asset-list behaviors). Single mode edits a plain string URL; asset-list
 * mode (`branch.multiple` or `format: "asset-list"`) edits an ordered
 * array of URLs, with drag/reorder controls per item.
 *
 * Both a manual URL input and drag-and-drop / file-picker upload share the
 * same validation path: HTTPS-only, and for image fields the image must actually
 * load before being accepted (see {@link canRenderImageUrl}). Other kinds are
 * checked by extension, like the server does.
 */
export function MediaEdit({ branch, value, onChange }: FieldEditProps) {
  const { t } = useTranslation()
  const domId = React.useId()
  const media = useMediaEdit({ branch, value, onChange })
  const { accept, maxSize, isMultiple, url, assets, error, isBusy, isDragging, setIsDragging } = media
  const { useCanBrowseMedia, components } = useFieldsConfig()
  const MediaPicker = components.MediaPicker
  const canBrowseMedia = useCanBrowseMedia()
  const [isPickerOpen, setIsPickerOpen] = React.useState(false)
  const showsImage = (candidate: string) => accept === "image" || isImageFileUrl(candidate)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const handleDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files[0]
    if (file) void media.upload(file)
  }

  const handleDragOver = (event: React.DragEvent) => {
    event.preventDefault()
    if (!isBusy) setIsDragging(true)
  }

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) void media.upload(file)
    event.target.value = ""
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return
    event.preventDefault()
    void media.applyUrlInput()
  }

  return (
    <div className="space-y-3">
      {/* Hidden file input */}
      <input
        ref={inputRef}
        id={`${domId}-file`}
        type="file"
        accept={fileInputAccept(accept)}
        className="hidden"
        onChange={handleInputChange}
      />

      {/* Single image preview */}
      {!isMultiple && url && showsImage(url) && (
        <div className="group relative h-48 w-full overflow-hidden rounded-lg border bg-muted transition-all">
          <img src={url} alt={t("gallery.preview")} className="size-full object-cover" />
          <div className="absolute top-2 right-2">
            <Button
              type="button"
              variant="destructive"
              size="icon"
              className="size-8 shadow-md"
              onClick={media.clear}
              disabled={isBusy}
              aria-label={t("media.removeImage")}
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Single file chip */}
      {!isMultiple && url && !showsImage(url) && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted p-2">
          <FileChip url={url} className="flex-1" />
          <Button
            type="button"
            variant="destructive"
            size="icon"
            className="size-8 shrink-0"
            onClick={media.clear}
            disabled={isBusy}
            aria-label={t("media.removeFile")}
          >
            <X className="size-4" />
          </Button>
        </div>
      )}

      {/* Input box + upload button */}
      <div className="space-y-2">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Input
              id={`${domId}-url`}
              type="text"
              value={media.urlInput}
              onChange={(e) => media.setUrlInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onBlur={() => void media.applyUrlInput()}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={() => setIsDragging(false)}
              placeholder={t(accept === "image" ? "media.imageLink" : "media.fileLink")}
              disabled={isBusy}
              className={cn(
                "pr-8 transition-all",
                isDragging && "border-primary ring-2 ring-primary/20 bg-muted"
              )}
            />
            {isBusy && (
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              </div>
            )}
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                onClick={() => inputRef.current?.click()}
                disabled={isBusy}
                aria-label={t("media.upload")}
                className="shrink-0"
              >
                <Upload className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("media.upload")}</TooltipContent>
          </Tooltip>
          {canBrowseMedia && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setIsPickerOpen(true)}
                  disabled={isBusy || (isMultiple && assets.length >= MAX_ASSET_LIST_ITEMS)}
                  aria-label={t("media.chooseFromLibrary")}
                  className="shrink-0"
                >
                  <Gallery className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("media.chooseFromLibrary")}</TooltipContent>
            </Tooltip>
          )}
        </div>
        {error && <p className="text-sm text-status-danger-foreground">{error}</p>}
      </div>

      {/* Multiple images gallery */}
      {isMultiple && assets.length > 0 && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
          {assets.map((assetUrl, index) => (
            <div key={assetUrl} className="group relative aspect-square overflow-hidden rounded-lg border bg-muted">
              {showsImage(assetUrl) ? (
                <img src={assetUrl} alt={t("gallery.preview")} className="size-full object-cover" />
              ) : (
                <FileChip url={assetUrl} className="size-full flex-col justify-center p-2" />
              )}
              <div /* design-ok: dark overlay on a user image, not a modal backdrop */ className="absolute inset-0 flex items-center justify-center gap-2 bg-black/60 opacity-0 transition-opacity group-hover:opacity-100">
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="size-8"
                  onClick={() => media.moveAsset(index, index - 1)}
                  aria-label={t("common.action.moveUp")}
                  disabled={index === 0 || isBusy}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className="size-8"
                  onClick={() => media.moveAsset(index, index + 1)}
                  aria-label={t("common.action.moveDown")}
                  disabled={index === assets.length - 1 || isBusy}
                >
                  <ArrowDown className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="icon"
                  className="size-8"
                  onClick={() => media.removeAt(index)}
                  aria-label={t("common.action.remove")}
                  disabled={isBusy}
                >
                  <X className="size-4" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {isPickerOpen && (
        <MediaPicker
          open
          onOpenChange={setIsPickerOpen}
          selection={isMultiple ? "multiple" : "single"}
          accept={accept}
          maxSize={maxSize}
          maxFiles={isMultiple ? MAX_ASSET_LIST_ITEMS - assets.length : 1}
          onPick={media.addPicked}
        />
      )}
    </div>
  )
}
