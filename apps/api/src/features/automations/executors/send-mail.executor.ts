// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { AutomationAction } from '@beechcms/core'
import type { ResolvedContext } from '../evaluator/context-resolver'
import type { DeliveryMediaGrantor } from '../../../shared/services/media/delivery-media-grants'
import { resolveMailTransport, sendAutomationMail, type EmailProviderFactory } from '../../../shared/email'
import { interpolate } from '../engine/automation-runner.utils'

type SendMailAction = Extract<AutomationAction, { type: 'send_mail' }>

export async function executeSendMail(
  action: SendMailAction,
  context: ResolvedContext,
  env: Record<string, string | undefined>,
  grantMedia?: DeliveryMediaGrantor,
  emailProvider?: EmailProviderFactory,
): Promise<void> {
  const missingFields: string[] = []
  const logMissing = (field: string) => missingFields.push(field)

  const to = interpolate(action.to, context, { escape: 'none', defaultValue: '[missing]', onMissing: logMissing })
  const subject = interpolate(action.subject_template, context, { escape: 'none', defaultValue: '[missing]', onMissing: logMissing })
  const renderedBody = interpolate(action.body_template, context, { escape: 'html', defaultValue: '[missing]', onMissing: logMissing })
  const body = grantMedia ? await grantMedia(renderedBody, { escapeHtml: true }) : renderedBody

  if (missingFields.length > 0) {
    console.warn('[automations:send_mail] placeholders evaluated to default value due to missing concrete data:', missingFields)
  }

  const transport = resolveMailTransport(env, emailProvider)
  if (!transport) {
    console.error('[automations:send_mail] Execution skipped: no email provider is configured (EMAIL_API_KEY, RESEND_API_KEY, SMTP_HOST with EMAIL_PROVIDER=smtp, or the emailProvider option of the Worker).')
    return
  }

  try {
    await sendAutomationMail({
      to,
      subject,
      body,
      ...transport,
    })
  } catch (error) {
    console.error('[automations:send_mail] failed to send automation email via provider:', error)
    throw error
  }
}
