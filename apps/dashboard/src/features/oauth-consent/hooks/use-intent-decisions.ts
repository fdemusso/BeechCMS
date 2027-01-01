// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { problemCode } from '@/lib/http/api-error'
import { approvalFailureKey } from '../lib/approval-failure'
import { useApproveAgentIntent, useRejectAgentIntent } from './use-oauth-consent'

/** Toast key of each failure the server names; any other failure shows the generic one. */
const PROBLEM_TOASTS: Readonly<Record<string, string>> = {
  intent_expired: 'oauth.intents.toast.expired',
  intent_not_pending: 'oauth.intents.toast.notPending',
  intent_not_found: 'oauth.intents.toast.notFound',
}

/** Approve/reject handlers for one intent; every failure toasts, and the ones the server names also close the dialog. */
export function useIntentDecisions(intentId: string | null, onOpenChange: (open: boolean) => void) {
  const { t } = useTranslation()
  const approve = useApproveAgentIntent()
  const reject = useRejectAgentIntent()

  const handleFailure = (failure: unknown) => {
    const toastKey = PROBLEM_TOASTS[problemCode(failure) ?? '']
    if (!toastKey) {
      toast.error(t('oauth.intents.toast.error'))
      return
    }
    toast.error(t(toastKey))
    onOpenChange(false)
  }

  const handleApprove = async () => {
    if (!intentId) return
    try {
      const { result } = await approve.mutateAsync(intentId)
      if (result.status < 400) toast.success(t('oauth.intents.toast.executed'))
      else toast.error(t(approvalFailureKey(result), { status: result.status }))
      onOpenChange(false)
    } catch (failure) {
      handleFailure(failure)
    }
  }

  const handleReject = async () => {
    if (!intentId) return
    try {
      await reject.mutateAsync(intentId)
      toast.success(t('oauth.intents.toast.rejected'))
      onOpenChange(false)
    } catch (failure) {
      handleFailure(failure)
    }
  }

  return { handleApprove, handleReject, approving: approve.isPending, rejecting: reject.isPending }
}
