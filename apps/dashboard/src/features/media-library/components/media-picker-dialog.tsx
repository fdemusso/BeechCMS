// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useCallback, useMemo, useState, type ReactElement } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Loader } from "@/components/icons"
import type { MediaPickerProps } from "@/components/fields/types"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { fileInputAccept } from "@/lib/file-accept"
import { usePermissions } from "@/features/shared"
import { lookupMediaFiles } from "../api/media-library.api"
import { MEDIA_LIBRARY_QUERY_KEYS } from "../consts/media-library.keys"
import { useMediaUploadQueue } from "../hooks/use-media-upload-queue"
import { formatMediaBytes } from "../lib/media-file-display"
import { DEFAULT_MEDIA_LIBRARY_LOCATION, type MediaLibraryLocation } from "../lib/media-library-location"
import type { MediaLibraryConstraint, MediaPickedFile } from "../lib/media-picker"
import { MediaLibraryBrowser } from "./media-library-browser"
import { MediaUploadPanel } from "./media-upload-panel"
import { UploadFilesButton } from "./upload-files-button"

const PICKER_START_LOCATION: MediaLibraryLocation = { ...DEFAULT_MEDIA_LIBRARY_LOCATION, allFolders: true }

/**
 * The library browser in a dialog, for a file field. It lists only what the field accepts, uploads into the
 * library, and confirms that every chosen file still exists before it hands the URLs to the field.
 */
export function MediaPickerDialog({
  open,
  onOpenChange,
  selection,
  accept,
  maxSize,
  maxFiles,
  onPick,
}: MediaPickerProps): ReactElement {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const { canGlobally } = usePermissions()
  const canUpload = canGlobally("media:upload")
  const [location, setLocation] = useState<MediaLibraryLocation>(PICKER_START_LOCATION)
  const [picked, setPicked] = useState<readonly MediaPickedFile[]>([])
  const [isLookingUp, setIsLookingUp] = useState(false)
  const constraint = useMemo<MediaLibraryConstraint>(() => ({ accept, maxBytes: maxSize }), [accept, maxSize])

  const handleUploaded = useCallback(
    (file: MediaPickedFile) =>
      setPicked((current) =>
        selection === "single" ? [file] : current.some((candidate) => candidate.key === file.key) ? current : [...current, file],
      ),
    [selection],
  )
  const queue = useMediaUploadQueue({ constraint, onUploaded: handleUploaded })
  const isUploading = queue.items.some((item) => item.status === "queued" || item.status === "uploading")
  const hasTooMany = picked.length > maxFiles
  const canConfirm = picked.length > 0 && !hasTooMany && !isUploading && !isLookingUp

  const confirm = async () => {
    setIsLookingUp(true)
    try {
      const { files, missingKeys } = await lookupMediaFiles(picked.map((file) => file.key))
      if (missingKeys.length === 0) {
        onPick(files.map((file) => file.url))
        onOpenChange(false)
        return
      }
      setPicked((current) => current.filter((file) => !missingKeys.includes(file.key)))
      toast.error(t("mediaLibrary.picker.gone", { count: missingKeys.length }))
      void queryClient.invalidateQueries({ queryKey: MEDIA_LIBRARY_QUERY_KEYS.all })
    } catch {
      toast.error(t("mediaLibrary.errors.failed"))
    } finally {
      setIsLookingUp(false)
    }
  }

  const blockedReason = hasTooMany
    ? t("mediaLibrary.picker.tooMany", { count: maxFiles })
    : isUploading
      ? t("mediaLibrary.picker.waitUploads")
      : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{selection === "single" ? t("media.chooseFromLibrary") : t("mediaLibrary.picker.titleMultiple")}</DialogTitle>
          <DialogDescription>
            {t(`mediaLibrary.picker.constraint.${accept}`, { size: formatMediaBytes(maxSize, i18n.language) })}
          </DialogDescription>
          {canUpload && (
            <div className="pt-2">
              <UploadFilesButton
                variant="outline"
                accept={fileInputAccept(accept)}
                onFiles={(files) => queue.add(files, location.folderId)}
              />
            </div>
          )}
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          {queue.items.length > 0 && <MediaUploadPanel queue={queue} />}
          <MediaLibraryBrowser
            location={location}
            onLocationChange={setLocation}
            onUploadFiles={canUpload ? queue.add : undefined}
            pick={{ selection, constraint, picked, onPickedChange: setPicked }}
          />
        </div>

        <DialogFooter className="items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {t("mediaLibrary.picker.selected", { count: picked.length })}
            {blockedReason && (
              <span className={hasTooMany ? "ml-2 text-status-danger-foreground" : "ml-2"}>{blockedReason}</span>
            )}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.action.cancel")}
            </Button>
            <Button type="button" disabled={!canConfirm} onClick={() => void confirm()}>
              {isLookingUp && <Loader className="size-4 animate-spin" />}
              {selection === "single" ? t("mediaLibrary.picker.choose") : t("mediaLibrary.picker.add", { count: picked.length })}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
