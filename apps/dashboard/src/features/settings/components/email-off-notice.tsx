// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from 'react-i18next'
import { CONFIGURE_EMAIL_DOCS_URL } from '@/lib/docs-links'
import { useGeneralSettings } from '../hooks/use-settings'

interface EmailOffNoticeProps {
  /** What does not work here because of it, already translated. */
  readonly title: string
  readonly description: string
}

/** On a site that cannot send email: what does not work because of it, and where to read how to set it up. */
export function EmailOffNotice({ title, description }: EmailOffNoticeProps) {
  const { t } = useTranslation()
  const { data: settings } = useGeneralSettings()
  // While loading, or if loading failed, nothing is known: only a confirmed "no" is worth a warning.
  if (settings?.features?.email !== false) return null

  return (
    <div role="note" className="space-y-1.5 rounded-lg bg-status-warning-soft px-4 py-3 text-sm text-status-warning-foreground">
      <p className="font-medium">{title}</p>
      <p>{description}</p>
      <p>
        {t('settings.security.emailOff.remedy')}{' '}
        <a href={CONFIGURE_EMAIL_DOCS_URL} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">
          {t('settings.security.emailOff.link')}
        </a>
      </p>
    </div>
  )
}
