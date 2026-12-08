// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { ENTRY_TEMPLATE_NAME_MAX_LENGTH } from "@beechcms/core"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

// Grammar tokens of the template date expressions: code, not copy.
const EXPRESSION_TOKENS = { today: "{{today}}", offset: "{{today+7}}", now: "{{now}}" }

export interface TemplateNameFieldProps {
  readonly value: string
  readonly error: string | undefined
  readonly onChange: (name: string) => void
}

/** The name input a template-mode form shows above its fields. */
export function TemplateNameField({ value, error, onChange }: TemplateNameFieldProps) {
  const { t } = useTranslation()
  return (
    <Field>
      <FieldLabel htmlFor="entry-template-name">{t("content.editor.templateMode.nameLabel")}</FieldLabel>
      <Input
        id="entry-template-name"
        value={value}
        maxLength={ENTRY_TEMPLATE_NAME_MAX_LENGTH}
        aria-invalid={Boolean(error)}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldDescription>{t("content.editor.templateMode.expressionsHint", EXPRESSION_TOKENS)}</FieldDescription>
      {error && <FieldError>{error}</FieldError>}
    </Field>
  )
}
