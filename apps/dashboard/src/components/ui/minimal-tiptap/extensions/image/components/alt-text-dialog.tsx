// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AltTextFields, toAltAttributes, type AltText } from "../../../components/image/alt-text-fields"

interface AltTextDialogProps {
  /** The text the image has now. Read when the dialog mounts: mount it only while it is open. */
  initialValue: AltText
  onClose: () => void
  onSave: (attributes: ReturnType<typeof toAltAttributes>) => void
}

export function AltTextDialog({ initialValue, onClose, onSave }: AltTextDialogProps) {
  const { t } = useTranslation()
  const [value, setValue] = React.useState(initialValue)

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    // The entry form is an ancestor in the React tree, and would save the entry.
    e.stopPropagation()
    onSave(toAltAttributes(value))
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("editor.editAltText")}</DialogTitle>
          <DialogDescription className="sr-only">{t("editor.altTextHint")}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit}>
          <AltTextFields value={value} onChange={setValue} />
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={onClose}>{t("common.action.cancel")}</Button>
            <Button type="submit">{t("common.action.save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
