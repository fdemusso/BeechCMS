// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from 'react-i18next'
import { Loader as Loader2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SettingsActions, SettingsFieldError, SettingsRow, SettingsSection } from '@/components/ui/settings-section'
import { sectionDescriptionDomId } from '@/components/ui/settings-section-ids'
import { formatTime, toDate } from '@/lib/locale'
import { useEmailChange } from '../hooks/use-email-change'
import { useMfaStatus, useProfile } from '../hooks/use-settings'
import type { PendingEmailChange } from '../types/settings.types'
import { ConfirmCredentialsDialog } from './confirm-credentials-dialog'
import { EmailOffNotice } from './email-off-notice'

interface PendingNoticeProps {
  readonly pending: PendingEmailChange
  readonly isCancelling: boolean
  readonly onCancel: () => void
}

/** Which address is waiting, until when, and the way out. */
function PendingNotice({ pending, isCancelling, onCancel }: PendingNoticeProps) {
  const { t } = useTranslation()
  return (
    <div role="status" className="mt-4 space-y-1.5 rounded-lg bg-status-info-soft px-4 py-3 text-sm text-status-info-foreground">
      <p className="font-medium">{t('settings.emailChange.pending.title')}</p>
      <p className="break-words">
        {t('settings.emailChange.pending.desc', { email: pending.newEmail, time: formatTime(toDate(pending.expiresAt)) })}
      </p>
      <p>{t('settings.emailChange.pending.notArrived')}</p>
      <Button type="button" variant="outline" size="sm" disabled={isCancelling} onClick={onCancel}>
        {isCancelling && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
        {t('settings.emailChange.pending.cancel')}
      </Button>
    </div>
  )
}

/** The email the account signs in with, and the request to change it. Off on a site that cannot send the link. */
export function EmailSection() {
  const { t } = useTranslation()
  const { data: profile } = useProfile()
  const { data: mfaStatus } = useMfaStatus()
  const change = useEmailChange()

  return (
    <SettingsSection id="email" title={t('settings.emailChange.title')} description={t('settings.emailChange.desc')}>
      <EmailOffNotice className="mt-4" title={t('settings.emailChange.off.title')} description={t('settings.emailChange.off.desc')} />
      {change.pending && <PendingNotice pending={change.pending} isCancelling={change.isCancelling} onCancel={change.cancel} />}

      <form noValidate onSubmit={change.submit} aria-describedby={sectionDescriptionDomId('email')} aria-busy={change.isSending}>
        <SettingsRow label={t('settings.emailChange.current')} htmlFor="current-email">
          <Input id="current-email" type="email" value={profile?.email ?? ''} readOnly />
        </SettingsRow>

        <SettingsRow label={t('settings.emailChange.new')} htmlFor="new-email">
          <Input
            id="new-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            disabled={!change.canSendEmail}
            value={change.newEmail}
            onChange={e => change.changeNewEmail(e.target.value)}
            placeholder={t('settings.emailChange.placeholder')}
            aria-invalid={change.error !== null || undefined}
            aria-describedby={change.error ? 'new-email-error' : undefined}
          />
          {change.error && <SettingsFieldError id="new-email-error">{change.error}</SettingsFieldError>}
        </SettingsRow>

        <SettingsActions>
          <Button type="submit" variant="outline" disabled={!change.canSendEmail || change.isSending}>
            {change.isSending && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
            {t('settings.emailChange.submit')}
          </Button>
        </SettingsActions>
      </form>
      <ConfirmCredentialsDialog
        open={change.confirmOpen}
        onOpenChange={change.setConfirmOpen}
        title={t('settings.security.twoFactor.reauth.title')}
        description={t('settings.emailChange.confirmDesc')}
        submitLabel={t('settings.emailChange.submit')}
        codeExpected={mfaStatus === 'active'}
        onSubmit={change.send}
      />
    </SettingsSection>
  )
}
