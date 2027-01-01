// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { isValidAccountEmail } from '@beechcms/core'
import { securityProblem, securityProblemMessageKey } from '../lib/security-problems'
import type { StrongReauthPayload } from '../types/settings.types'
import { useCancelEmailChange, useGeneralSettings, usePendingEmailChange, useRequestEmailChange } from './use-settings'

/**
 * State of the change-email form. It is sent without credentials first: the server asks for them only when no
 * confirmation window is open, and that opens the popup.
 */
export function useEmailChange() {
  const { t } = useTranslation()
  const { data: settings } = useGeneralSettings()
  const { data: pending } = usePendingEmailChange()
  const requestChange = useRequestEmailChange()
  const cancelChange = useCancelEmailChange()
  const [newEmail, setNewEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const send = async (credentials?: StrongReauthPayload) => {
    await requestChange.mutateAsync({
      newEmail: newEmail.trim(),
      ...(credentials ? { currentPassword: credentials.password, mfaCode: credentials.code } : {}),
    })
    setNewEmail('')
    toast.success(t('settings.emailChange.sent'))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!isValidAccountEmail(newEmail.trim())) {
      setError(t('settings.emailChange.errors.invalidAddress'))
      return
    }
    setError(null)
    try {
      await send()
    } catch (err) {
      const problem = securityProblem(err)
      if (problem === 'reauth-required') setConfirmOpen(true)
      else setError(t(problem ? securityProblemMessageKey(err) : 'settings.emailChange.errors.generic'))
    }
  }

  const cancel = async () => {
    try {
      await cancelChange.mutateAsync()
      toast.success(t('settings.emailChange.pending.cancelled'))
    } catch {
      toast.error(t('settings.emailChange.errors.generic'))
    }
  }

  return {
    /** False only when the site is known to have no way to send email. */
    canSendEmail: settings?.features?.email !== false,
    pending: pending ?? null,
    newEmail,
    changeNewEmail: (value: string) => { setNewEmail(value); setError(null) },
    error,
    confirmOpen,
    setConfirmOpen,
    isSending: requestChange.isPending,
    isCancelling: cancelChange.isPending,
    submit,
    send,
    cancel,
  }
}
