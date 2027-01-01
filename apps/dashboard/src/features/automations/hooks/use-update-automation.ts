// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { isApiError } from '@/lib/http/api-error'
import { automationsApi, type UpdateAutomationDto } from '../api/automations.api'
import { AUTOMATION_QUERY_KEYS } from '../consts/automation.keys'

export function useUpdateAutomation(seedSlug: string) {
  const queryClient = useQueryClient()
  const { t } = useTranslation()

  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateAutomationDto }) =>
      automationsApi.update(id, body),
    onSuccess: (_, { id }) => {
      void queryClient.invalidateQueries({ queryKey: AUTOMATION_QUERY_KEYS.list(seedSlug) })
      void queryClient.invalidateQueries({ queryKey: AUTOMATION_QUERY_KEYS.item(id) })
      toast.success(t('automations.toast.updated'))
    },
    onError: (error) => {
      // A refusal names the missing permission or the hidden field, which a generic message would not.
      toast.error((isApiError(error) ? error.data?.detail : undefined) ?? t('automations.toast.error'))
    },
  })
}
