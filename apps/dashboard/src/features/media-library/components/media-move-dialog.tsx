// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { MAX_MEDIA_FOLDER_DEPTH, type MediaFolder } from "@beechcms/core"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FieldError } from "@/components/ui/field"
import { useMediaFolders, useMoveMediaFiles, useUpdateMediaFolder } from "../hooks/use-media-library"
import { mediaErrorCode } from "../lib/media-error"
import { mediaFolderDescendantIds } from "../lib/folder-tree"
import { MediaFolderTree } from "./media-folder-tree"

export interface MediaMoveDialogProps {
  readonly target: { readonly kind: "files"; readonly keys: readonly string[] } | { readonly kind: "folder"; readonly folder: MediaFolder }
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onMoved?: () => void
  /** Where the tree starts selected: the folder being browsed. A folder target starts on its own parent. */
  readonly startFolderId?: string | null
}

interface FieldFailure {
  readonly key: string
  readonly params?: Record<string, number>
}

export function MediaMoveDialog({ target, open, onOpenChange, onMoved, startFolderId = null }: MediaMoveDialogProps) {
  const { t } = useTranslation()
  const { data: folders = [] } = useMediaFolders()
  const moveFiles = useMoveMediaFiles()
  const updateFolder = useUpdateMediaFolder()
  const initialDestination = target.kind === "folder" ? target.folder.parentId : startFolderId
  const [destination, setDestination] = useState<string | null>(initialDestination)
  const [failure, setFailure] = useState<FieldFailure | null>(null)
  const pending = moveFiles.isPending || updateFolder.isPending

  useEffect(() => {
    if (!open) return
    setDestination(initialDestination)
    setFailure(null)
  }, [open, initialDestination])

  const disabledIds = useMemo(
    () => (target.kind === "folder" ? mediaFolderDescendantIds(folders, target.folder.id) : undefined),
    [target, folders],
  )

  const refuse = (error: unknown) => {
    switch (mediaErrorCode(error)) {
      case "media_folder_not_found":
        return setFailure({ key: "mediaLibrary.errors.folderGone" })
      case "media_file_not_found":
        toast.error(t("mediaLibrary.errors.filesGone"))
        return onOpenChange(false)
      case "media_folder_cycle":
        return setFailure({ key: "mediaLibrary.errors.cycle" })
      case "media_folder_too_deep":
        return setFailure({ key: "mediaLibrary.errors.tooDeep", params: { max: MAX_MEDIA_FOLDER_DEPTH } })
      case "media_folder_name_taken":
        return setFailure({ key: "mediaLibrary.errors.nameTaken" })
      default:
        return void toast.error(t("mediaLibrary.errors.failed"))
    }
  }

  const handleSubmit = async () => {
    try {
      if (target.kind === "files") {
        const { moved } = await moveFiles.mutateAsync({ keys: target.keys, folderId: destination })
        toast.success(t("mediaLibrary.toast.moved", { count: moved }))
        onMoved?.()
      } else {
        await updateFolder.mutateAsync({ folderId: target.folder.id, patch: { parentId: destination } })
      }
      onOpenChange(false)
    } catch (error) {
      refuse(error)
    }
  }

  const title =
    target.kind === "files"
      ? t("mediaLibrary.dialogs.move.filesTitle", { count: target.keys.length })
      : t("mediaLibrary.dialogs.move.folderTitle", { name: target.folder.name })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="max-h-72 overflow-y-auto">
          <MediaFolderTree
            folders={folders}
            selectedFolderId={destination}
            disabledIds={disabledIds}
            onSelect={(folderId) => {
              setDestination(folderId)
              setFailure(null)
            }}
          />
        </div>
        {failure && <FieldError>{t(failure.key, failure.params)}</FieldError>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.action.cancel")}
          </Button>
          <Button type="button" disabled={pending} onClick={() => void handleSubmit()}>
            {t("mediaLibrary.dialogs.move.submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
