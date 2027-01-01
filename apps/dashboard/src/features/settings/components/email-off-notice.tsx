// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from 'react-i18next'
import { CONFIGURE_EMAIL_DOCS_URL } from '@/lib/docs-links'
import { useGeneralSettings } from '../hooks/use-settings'

/** On a site that cannot send email: which security messages never arrive, and where to read how to set it up. */
export function EmailOffNotice() {
  const { t } = useTranslation()
  const { data: settings } = useGeneralSettings()
  // While loading, or if loading failed, nothing is known: only a confirmed "no" is worth a warning.
  if (settings?.features?.email !== false) return null

  return (
    <div role="note" className="space-y-1.5 rounded-lg bg-status-warning-soft px-4 py-3 text-sm text-status-warning-foreground">
      <p className="font-medium">{t('settings.security.emailOff.title')}</p>
      <p>{t('settings.security.emailOff.desc')}</p>
      <p>
        {t('settings.security.emailOff.remedy')}{' '}
        <a href={CONFIGURE_EMAIL_DOCS_URL} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">
          {t('settings.security.emailOff.link')}
        </a>
      </p>
    </div>
  )
}
