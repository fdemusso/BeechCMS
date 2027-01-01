// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { carriesLocalizedContent, type Branch } from "@beechcms/core"
import { useLocaleConfig } from "@/features/shared"
import type { LocaleSwitcherProps } from "../renderer/locale-switcher"
import { localeCompletion, localizedFieldStates, projectLocale } from "../lib/localized-form"

/**
 * The language the editor shows, and the form as seen in it. Scoped to the seed being edited: a seed without
 * localized content edits exactly as before, even when another seed is localized.
 */
export function useEntryLocalization(branches: readonly Branch[], formData: Record<string, unknown>) {
  const carriesLocalized = React.useMemo(() => branches.some(carriesLocalizedContent), [branches])
  const projectLocaleConfig = useLocaleConfig()
  const localeConfig = carriesLocalized ? projectLocaleConfig : undefined
  const [selectedLocale, setSelectedLocale] = React.useState<string | undefined>(undefined)
  const activeLocale = localeConfig
    ? (selectedLocale && localeConfig.locales.includes(selectedLocale) ? selectedLocale : localeConfig.defaultLocale)
    : undefined
  // With one content language, dictionaries are still edited (under the default locale), but there is nothing to
  // switch and the top-level fields show no locale signals.
  const isMultilingual = localeConfig !== undefined && localeConfig.locales.length > 1

  const fieldStates = React.useMemo(
    () => (isMultilingual && activeLocale ? localizedFieldStates(branches, formData, activeLocale, localeConfig) : {}),
    [branches, formData, activeLocale, localeConfig, isMultilingual]
  )
  const completion = React.useMemo(
    () => (localeConfig ? localeCompletion(branches, formData, localeConfig) : {}),
    [branches, formData, localeConfig]
  )
  const viewFormData = React.useMemo(
    () => (localeConfig && activeLocale ? projectLocale(branches, formData, activeLocale, localeConfig) : formData),
    [branches, formData, activeLocale, localeConfig]
  )
  const localeSwitcher: LocaleSwitcherProps | undefined = isMultilingual && activeLocale
    ? {
        locales: localeConfig.locales,
        defaultLocale: localeConfig.defaultLocale,
        activeLocale,
        completion,
        onLocaleChange: setSelectedLocale,
      }
    : undefined

  return {
    localeConfig,
    isLocaleConfigPending: carriesLocalized && !projectLocaleConfig,
    activeLocale,
    fieldStates,
    viewFormData,
    localeSwitcher,
  }
}
