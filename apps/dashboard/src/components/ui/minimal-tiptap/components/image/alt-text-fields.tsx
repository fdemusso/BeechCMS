// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

/** What the fields hold while the user edits. The text survives switching `decorative` on and off again. */
export interface AltText {
  alt: string
  decorative: boolean
}

export const EMPTY_ALT_TEXT: AltText = { alt: "", decorative: false }

/** The image attributes to store. A missing text is `null`, so that it never looks like an intended empty one. */
export function toAltAttributes({ alt, decorative }: AltText): { alt: string | null; decorative: boolean } {
  return { alt: decorative ? "" : alt.trim() || null, decorative }
}

interface AltTextFieldsProps {
  value: AltText
  onChange: (value: AltText) => void
}

export function AltTextFields({ value, onChange }: AltTextFieldsProps) {
  const { t } = useTranslation()
  const id = React.useId()

  return (
    <div className="space-y-4">
      <Field>
        <FieldLabel htmlFor={`${id}-alt`}>{t("editor.altText")}</FieldLabel>
        <Input
          id={`${id}-alt`}
          value={value.alt}
          disabled={value.decorative}
          aria-describedby={`${id}-alt-hint`}
          onChange={(e) => onChange({ ...value, alt: e.target.value })}
        />
        <FieldDescription id={`${id}-alt-hint`}>{t("editor.altTextHint")}</FieldDescription>
      </Field>
      <Field orientation="horizontal">
        <Checkbox
          id={`${id}-decorative`}
          checked={value.decorative}
          aria-describedby={`${id}-decorative-hint`}
          onCheckedChange={(checked) => onChange({ ...value, decorative: checked === true })}
        />
        <div className="space-y-1">
          <FieldLabel htmlFor={`${id}-decorative`}>{t("editor.decorativeImage")}</FieldLabel>
          <FieldDescription id={`${id}-decorative-hint`}>{t("editor.decorativeImageHint")}</FieldDescription>
        </div>
      </Field>
    </div>
  )
}
