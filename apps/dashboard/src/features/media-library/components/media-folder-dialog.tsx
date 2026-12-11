// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { MAX_MEDIA_FOLDER_DEPTH, MEDIA_FOLDER_NAME_MAX, mediaFolderNameSchema, type MediaFolder } from "@beechcms/core"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useCreateMediaFolder, useUpdateMediaFolder } from "../hooks/use-media-library"
import { mediaErrorCode } from "../lib/media-error"

interface FieldFailure {
  readonly key: string
  readonly params?: Record<string, number>
}

export type MediaFolderDialogProps = {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
} & (
  | { readonly mode: "create"; readonly parentId: string | null }
  | { readonly mode: "rename"; readonly folder: MediaFolder }
)

/** Why a typed name is refused before any request, in the order a person would fix it. */
function nameFailure(name: string): FieldFailure | null {
  if (mediaFolderNameSchema.safeParse(name).success) return null
  const trimmed = name.trim()
  if (trimmed === "") return { key: "mediaLibrary.errors.nameRequired" }
  if (trimmed.length > MEDIA_FOLDER_NAME_MAX) return { key: "mediaLibrary.errors.nameTooLong", params: { max: MEDIA_FOLDER_NAME_MAX } }
  return { key: "mediaLibrary.errors.nameInvalid" }
}

export function MediaFolderDialog(props: MediaFolderDialogProps) {
  const { open, onOpenChange } = props
  const { t } = useTranslation()
  const createFolder = useCreateMediaFolder()
  const updateFolder = useUpdateMediaFolder()
  const initialName = props.mode === "rename" ? props.folder.name : ""
  const [name, setName] = useState(initialName)
  const [failure, setFailure] = useState<FieldFailure | null>(null)
  const pending = createFolder.isPending || updateFolder.isPending

  useEffect(() => {
    if (!open) return
    setName(initialName)
    setFailure(null)
  }, [open, initialName])

  const handleServerError = (error: unknown) => {
    switch (mediaErrorCode(error)) {
      case "media_folder_name_taken":
        return setFailure({ key: "mediaLibrary.errors.nameTaken" })
      case "media_folder_too_deep":
        return setFailure({ key: "mediaLibrary.errors.tooDeep", params: { max: MAX_MEDIA_FOLDER_DEPTH } })
      case "media_folder_limit_reached":
        return setFailure({ key: "mediaLibrary.errors.limitReached" })
      case "media_folder_not_found":
        toast.error(t("mediaLibrary.errors.folderGone"))
        return onOpenChange(false)
      default:
        return void toast.error(t("mediaLibrary.errors.failed"))
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const refusal = nameFailure(name)
    if (refusal) return setFailure(refusal)
    const trimmed = name.trim()

    try {
      if (props.mode === "create") {
        await createFolder.mutateAsync({ name: trimmed, parentId: props.parentId })
        toast.success(t("mediaLibrary.toast.folderCreated"))
      } else {
        if (trimmed !== props.folder.name) {
          await updateFolder.mutateAsync({ folderId: props.folder.id, patch: { name: trimmed } })
          toast.success(t("mediaLibrary.toast.folderRenamed"))
        }
      }
      onOpenChange(false)
    } catch (error) {
      handleServerError(error)
    }
  }

  const titleKey = props.mode === "create" ? "mediaLibrary.dialogs.newFolder.title" : "mediaLibrary.dialogs.renameFolder.title"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t(titleKey)}</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="media-folder-name">{t("mediaLibrary.dialogs.folderName")}</FieldLabel>
            <Input
              id="media-folder-name"
              value={name}
              autoFocus
              aria-invalid={failure !== null || undefined}
              onChange={(event) => {
                setName(event.target.value)
                setFailure(null)
              }}
            />
            {failure && <FieldError>{t(failure.key, failure.params)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.action.cancel")}
            </Button>
            <Button type="submit" disabled={pending}>
              {props.mode === "create" ? t("common.create") : t("common.action.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
