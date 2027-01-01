// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { isApiError } from '@/lib/http/api-error'
import { securityProblem, securityProblemMessageKey } from '../lib/security-problems'
import { useChangePassword } from './use-settings'

/**
 * State of the change-password form. It is sent without a code first: the server checks the password before it asks
 * for a code, so a wrong password fails here and only a correct one opens the two-factor popup.
 *
 * @param onMismatch called when the confirmation differs from the new password, to move the focus to it.
 */
export function usePasswordChange(onMismatch: () => void) {
  const { t } = useTranslation()
  const changePassword = useChangePassword()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [confirmMismatch, setConfirmMismatch] = useState(false)
  const [codeOpen, setCodeOpen] = useState(false)

  const send = async (mfaCode?: string) => {
    await changePassword.mutateAsync({ currentPassword, newPassword, ...(mfaCode ? { mfaCode } : {}) })
    toast.success(t('settings.profile.password.success'))
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
  }

  const showFailure = (err: unknown) => {
    const problem = securityProblem(err)
    if (problem === 'mfa-code-required') {
      setCodeOpen(true)
      return
    }
    if (problem) {
      setFormError(t(securityProblemMessageKey(err)))
      return
    }
    // Problem bodies carry `detail`; the settings validation refusals carry `error`.
    toast.error((isApiError(err) ? (err.data?.detail ?? err.data?.error) : undefined) ?? t('settings.profile.password.error'))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (newPassword !== confirmPassword) {
      // Said next to the field instead of in a toast that is gone before it is read.
      setConfirmMismatch(true)
      onMismatch()
      return
    }
    if (newPassword === currentPassword) {
      setFormError(t('settings.profile.passwordSame'))
      return
    }
    setFormError(null)
    try {
      await send()
    } catch (err) {
      showFailure(err)
    }
  }

  return {
    currentPassword,
    changeCurrentPassword: (value: string) => { setCurrentPassword(value); setFormError(null) },
    newPassword,
    changeNewPassword: (value: string) => { setNewPassword(value); setConfirmMismatch(false); setFormError(null) },
    confirmPassword,
    changeConfirmPassword: (value: string) => { setConfirmPassword(value); setConfirmMismatch(false) },
    formError,
    confirmMismatch,
    codeOpen,
    setCodeOpen,
    isSending: changePassword.isPending,
    submit,
    send,
  }
}
