// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { parseAccountLanguage, type AccountLanguage } from '@beechcms/core'
import { ME_QUERY_KEY, useMe, type MeResponse } from '@/features/shared'
import { settingsApi } from '../api/settings.api'

/** Stores the language the caller's emails are written in. */
export function useSaveAccountLanguage() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (language: AccountLanguage) => settingsApi.updateLanguage(language),
    onSuccess: (_data, language) => {
      qc.setQueryData<MeResponse>(ME_QUERY_KEY, (me) => (me ? { ...me, language } : me))
    },
  })
}

/**
 * Records the language this Dashboard is shown in for an account that has none yet, so the first security email is
 * already in the right one. Silent: nobody asked for it, and the next visit tries again.
 */
export function useRecordAccountLanguage(): void {
  const { i18n } = useTranslation()
  const { data: me } = useMe()
  const { mutate } = useSaveAccountLanguage()
  const isMissing = me?.language === null

  useEffect(() => {
    const shown = parseAccountLanguage(i18n.resolvedLanguage ?? i18n.language)
    if (isMissing && shown) mutate(shown)
  }, [isMissing, i18n, mutate])
}
