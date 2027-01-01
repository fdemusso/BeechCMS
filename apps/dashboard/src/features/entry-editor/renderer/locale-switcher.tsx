// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { Globe } from "@/components/icons"
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import type { LocaleCompletion } from "../lib/localized-form"

/** Properties for the {@link LocaleSwitcher} component. */
export interface LocaleSwitcherProps {
  /** Registered content locales, in project order. */
  readonly locales: readonly string[]
  /** The project default locale (badged in the list). */
  readonly defaultLocale: string
  /** The locale the editor currently shows. */
  readonly activeLocale: string
  /** Per-locale completion of the entry being edited. */
  readonly completion: Readonly<Record<string, LocaleCompletion>>
  /** Fired with the picked locale. */
  readonly onLocaleChange: (locale: string) => void
  readonly disabled?: boolean
}

/**
 * The Entry Editor's content-language selector in the header.
 * Displayed as a globe icon button aligned with the editor tools, opening a dropdown
 * where options are colored by translation status (normal if translated, amber if partial, red if untranslated).
 */
export function LocaleSwitcher({ locales, defaultLocale, activeLocale, completion, onLocaleChange, disabled }: LocaleSwitcherProps) {
  const { t } = useTranslation()
  const switcherLabel = t("content.editor.localization.switcher.label")

  return (
    <Select value={activeLocale} onValueChange={onLocaleChange} disabled={disabled}>
      <Tooltip>
        <TooltipTrigger asChild>
          <SelectTrigger
            size="icon-sm"
            hideChevron
            aria-label={switcherLabel}
          >
            <Globe className="size-4" />
            <span className="sr-only">{switcherLabel}</span>
          </SelectTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {switcherLabel}
        </TooltipContent>
      </Tooltip>
      <SelectContent align="end" className="w-auto min-w-36">
        {locales.map((locale) => {
          const { filled, total } = completion[locale] ?? { filled: 0, total: 0 }
          const isUntranslated = total > 0 && filled === 0
          const isPartiallyTranslated = total > 0 && filled > 0 && filled < total
          const status = isUntranslated ? "untranslated" : isPartiallyTranslated ? "partial" : "translated"

          return (
            <SelectItem
              key={locale}
              value={locale}
              data-status={status}
              className={cn(
                "text-xs cursor-pointer",
                isUntranslated && "text-status-danger-foreground focus:text-status-danger-foreground",
                isPartiallyTranslated && "text-status-warning-foreground focus:text-status-warning-foreground"
              )}
            >
              <span className="font-medium">{locale.toUpperCase()}</span>
              {locale === defaultLocale && (
                <span className="text-xs text-muted-foreground font-normal">
                  {t("content.editor.localization.default.badge")}
                </span>
              )}
            </SelectItem>
          )
        })}
      </SelectContent>
    </Select>
  )
}
