// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"

/** The content language a localized field currently shows, next to its label. */
export function LocaleBadge({ locale }: { readonly locale: string }) {
  return (
    <span className="ml-1 rounded border px-1 text-xs font-medium uppercase text-muted-foreground">
      {locale}
    </span>
  )
}

/** Says a field has no value in `locale`, with "Copy from default" when there is one to copy. */
export function MissingTranslationNote({ locale, copyFromLocale, onCopy }: {
  readonly locale: string
  readonly copyFromLocale: string | null
  /** Absent: the note shows without the copy button. */
  readonly onCopy?: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>{t("content.editor.localization.missing", { locale: locale.toUpperCase() })}</span>
      {copyFromLocale && onCopy && (
        <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={onCopy}>
          {t("content.editor.localization.copyFromDefault", { locale: copyFromLocale.toUpperCase() })}
        </Button>
      )}
    </div>
  )
}
