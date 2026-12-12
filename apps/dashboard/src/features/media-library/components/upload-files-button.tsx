// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useRef, type ChangeEvent } from "react"
import { useTranslation } from "react-i18next"
import { DocumentUpload } from "@/components/icons"
import { Button } from "@/components/ui/button"

export interface UploadFilesButtonProps {
  readonly onFiles: (files: readonly File[]) => void
  readonly variant?: "default" | "outline"
  /** The `accept` attribute of the hidden input. */
  readonly accept?: string
}

/** The page header uses `default`; empty states use `outline`, so a view has one filled primary. */
export function UploadFilesButton({ onFiles, variant = "default", accept }: UploadFilesButtonProps) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = [...(event.target.files ?? [])]
    // Reset so picking the same file twice fires change again.
    event.target.value = ""
    if (picked.length > 0) onFiles(picked)
  }

  return (
    <>
      <Button type="button" variant={variant} onClick={() => inputRef.current?.click()}>
        <DocumentUpload className="size-4" />
        {t("mediaLibrary.upload.button")}
      </Button>
      <input ref={inputRef} type="file" accept={accept} multiple hidden onChange={handleChange} />
    </>
  )
}
