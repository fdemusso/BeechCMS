// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState, type Dispatch, type SetStateAction } from "react"
import { useTranslation } from "react-i18next"
import { useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { lookupMediaFiles } from "../api/media-library.api"
import { MEDIA_LIBRARY_QUERY_KEYS } from "../consts/media-library.keys"
import type { MediaPickedFile } from "../lib/media-picker"

export interface ConfirmPickedFilesOptions {
  readonly picked: readonly MediaPickedFile[]
  readonly setPicked: Dispatch<SetStateAction<readonly MediaPickedFile[]>>
  /** Receives the URLs of the chosen files, in the order the server returns them. */
  readonly onPick: (urls: string[]) => void
  readonly onClose: () => void
}

/**
 * Hands the chosen files to the field only if they all still exist. Otherwise the missing ones leave the
 * choice, the listing is refreshed, and the dialog stays open.
 */
export function useConfirmPickedFiles({ picked, setPicked, onPick, onClose }: ConfirmPickedFilesOptions) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [isLookingUp, setIsLookingUp] = useState(false)

  const confirm = async () => {
    setIsLookingUp(true)
    try {
      const { files, missingKeys } = await lookupMediaFiles(picked.map((file) => file.key))
      if (missingKeys.length === 0) {
        onPick(files.map((file) => file.url))
        onClose()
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

  return { confirm, isLookingUp }
}
