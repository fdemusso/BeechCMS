// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { MEDIA_DISPLAY_NAME_MAX, type MediaLibraryFile } from "@beechcms/core"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useRenameMediaFile } from "../hooks/use-media-library"
import { mediaErrorCode } from "../lib/media-error"

export interface MediaRenameFileDialogProps {
  readonly file: MediaLibraryFile
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}

export function MediaRenameFileDialog({ file, open, onOpenChange }: MediaRenameFileDialogProps) {
  const { t } = useTranslation()
  const renameFile = useRenameMediaFile()
  const [name, setName] = useState(file.name)
  const [failureKey, setFailureKey] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setName(file.name)
    setFailureKey(null)
  }, [open, file.name])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (trimmed === "") return setFailureKey("mediaLibrary.errors.nameRequired")
    if (trimmed.length > MEDIA_DISPLAY_NAME_MAX) return setFailureKey("mediaLibrary.errors.nameTooLong")

    // The original filename is stored as "no display name", so the file follows it if it ever changes.
    const displayName = trimmed === file.filename ? null : trimmed
    if (displayName === file.displayName) return onOpenChange(false)

    try {
      await renameFile.mutateAsync({ key: file.key, displayName })
      toast.success(t("mediaLibrary.toast.renamed"))
      onOpenChange(false)
    } catch (error) {
      if (mediaErrorCode(error) === "media_file_not_found") {
        toast.error(t("mediaLibrary.errors.fileGone"))
        return onOpenChange(false)
      }
      toast.error(t("mediaLibrary.errors.failed"))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t("mediaLibrary.dialogs.renameFile.title")}</DialogTitle>
            <DialogDescription>{t("mediaLibrary.dialogs.renameFile.original", { name: file.filename })}</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="media-file-name">{t("mediaLibrary.dialogs.renameFile.name")}</FieldLabel>
            <Input
              id="media-file-name"
              value={name}
              autoFocus
              aria-invalid={failureKey !== null || undefined}
              onChange={(event) => {
                setName(event.target.value)
                setFailureKey(null)
              }}
            />
            {failureKey && <FieldError>{t(failureKey, { max: MEDIA_DISPLAY_NAME_MAX })}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.action.cancel")}
            </Button>
            <Button type="submit" disabled={renameFile.isPending}>
              {t("common.action.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
