// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from 'react-i18next'
import { useFormContext } from 'react-hook-form'
import { X, ChevronUp, ChevronDown } from '@/components/icons'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import type { Branch } from '@beechcms/core'
import { SetVariableForm } from '../action-forms/set-variable-form'
import { WebhookForm } from '../action-forms/webhook-form'
import { SendMailForm } from '../action-forms/send-mail-form'
import { EditFieldForm } from '../action-forms/edit-field-form'
import { CreateEntryForm } from '../action-forms/create-entry-form'
import type { AutomationFormValues } from '../../schema/automation.schema'

const ACTION_BORDER: Record<string, string> = {
  set_variable: 'border-l-status-info',
  webhook: 'border-l-status-info',
  send_mail: 'border-l-status-live',
  edit_field: 'border-l-status-warning',
  create_entry: 'border-l-category',
}

interface ActionCardProps {
  index: number
  total: number
  seedBranches: Branch[]
  seedSlug?: string
  onRemove: () => void
  onMoveUp: () => void
  onMoveDown: () => void
}

export function ActionCard({ index, total, seedBranches, seedSlug, onRemove, onMoveUp, onMoveDown }: ActionCardProps) {
  const { t } = useTranslation()
  const { watch } = useFormContext<AutomationFormValues>()
  const type = watch(`actions.${index}.type` as any) as string

  return (
    <Card className={`border-l-4 ${ACTION_BORDER[type] ?? 'border-l-border'}`}>
      <CardHeader className="flex flex-row items-center justify-between p-3 pb-2">
        <span className="text-sm font-medium">{t(`automations.actions.${type}`)}</span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            onClick={onMoveUp}
            disabled={index === 0}
            aria-label={t('common.action.moveUp')}
          >
            <ChevronUp className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6"
            onClick={onMoveDown}
            disabled={index === total - 1}
            aria-label={t('common.action.moveDown')}
          >
            <ChevronDown className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-status-danger-foreground hover:text-status-danger-foreground"
            onClick={onRemove}
            aria-label={t('automations.actions.removeAction')}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="p-3 pt-0">
        {type === 'set_variable' && <SetVariableForm index={index} triggerSeedSlug={seedSlug} />}
        {type === 'webhook' && <WebhookForm index={index} triggerSeedSlug={seedSlug} />}
        {type === 'send_mail' && <SendMailForm index={index} />}
        {type === 'edit_field' && <EditFieldForm index={index} seedBranches={seedBranches} />}
        {type === 'create_entry' && <CreateEntryForm index={index} />}
      </CardContent>
    </Card>
  )
}
