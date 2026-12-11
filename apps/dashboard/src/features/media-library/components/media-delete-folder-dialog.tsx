// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import type { MediaFolder } from "@beechcms/core"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { useDeleteMediaFolder } from "../hooks/use-media-library"
import { mediaErrorCode } from "../lib/media-error"

export interface MediaDeleteFolderDialogProps {
  readonly folder: MediaFolder
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** Called after the folder is gone, so the browser can leave it when it was the current location. */
  readonly onDeleted: (folder: MediaFolder) => void
}

export function MediaDeleteFolderDialog({ folder, open, onOpenChange, onDeleted }: MediaDeleteFolderDialogProps) {
  const { t } = useTranslation()
  const deleteFolder = useDeleteMediaFolder()

  const handleConfirm = async () => {
    try {
      await deleteFolder.mutateAsync(folder.id)
      toast.success(t("mediaLibrary.toast.folderDeleted"))
      onDeleted(folder)
    } catch (error) {
      const code = mediaErrorCode(error)
      if (code === "media_folder_not_empty") {
        // A file landed meanwhile, and the file wins: the folder stays.
        toast.error(t("mediaLibrary.errors.notEmpty"))
      } else if (code === "media_folder_not_found") {
        toast.error(t("mediaLibrary.errors.folderGone"))
      } else {
        toast.error(t("mediaLibrary.errors.failed"))
      }
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("mediaLibrary.dialogs.deleteFolder.title", { name: folder.name })}
      description={t("mediaLibrary.dialogs.deleteFolder.description")}
      confirmVariant="destructive"
      onConfirm={() => void handleConfirm()}
    />
  )
}
