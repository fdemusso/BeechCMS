// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from 'react'
import { refreshToken } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import { securityProblem, securityProblemMessageKey } from '../lib/security-problems'
import { useConfirmEmailChange } from './use-settings'

export type ConfirmEmailState =
  | { step: 'ready'; errorKey: string | null }
  | { step: 'done'; email: string }
  | { step: 'invalid' }

/** Uses the link of a change of email. It waits for a click: a mail scanner that opens the page changes nothing. */
export function useConfirmEmail(token: string | null) {
  const { setToken } = useAuth()
  const confirmChange = useConfirmEmailChange()
  const [state, setState] = useState<ConfirmEmailState>(token ? { step: 'ready', errorKey: null } : { step: 'invalid' })

  const confirm = async () => {
    if (!token) return
    try {
      const email = await confirmChange.mutateAsync(token)
      setState({ step: 'done', email })
    } catch (error) {
      const problem = securityProblem(error)
      if (problem === 'email-change-invalid') setState({ step: 'invalid' })
      else setState({ step: 'ready', errorKey: problem ? securityProblemMessageKey(error) : 'settings.emailChange.errors.generic' })
      return
    }
    // The access token still carries the old email. The change is done, so a failure here only leaves it there longer.
    await refreshToken().then(setToken).catch(() => undefined)
  }

  return { state, confirm, isConfirming: confirmChange.isPending }
}
