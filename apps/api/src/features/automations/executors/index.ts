// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { AutomationAction, ContentRepository, Seed, IIdGenerator, IClock, ISiteSettingsRepository } from '@beechcms/core'
import type { ResolvedContext } from '../evaluator/context-resolver'
import type { DeliveryMediaGrantor } from '../../../shared/services/media/delivery-media-grants'
import type { EmailProviderFactory } from '../../../shared/email'
import { executeWebhook }      from './webhook.executor'
import { executeSendMail }     from './send-mail.executor'
import { executeEditField }    from './edit-field.executor'
import { executeCreateEntry }  from './create-entry.executor'
import { executeSetVariable }  from './set-variable.executor'

export interface ActionContext {
  entry: Record<string, unknown>
  env: Record<string, string | undefined>
  repository: ContentRepository
  getSeed: (slug: string) => Seed | null
  seed: Seed
  idGenerator: IIdGenerator
  siteSettings: Pick<ISiteSettingsRepository, 'getAll'>
  clock?: IClock
  /** Grants the media URLs of an outgoing payload at delivery time; absent when no signer is configured. */
  grantMedia?: DeliveryMediaGrantor
  /** The email service of the project; absent when it uses a built-in one. */
  emailProvider?: EmailProviderFactory
  /** When retries of `send_mail` stop, in milliseconds. Set when the emails share the time limit of a request. */
  emailRetryUntil?: number
  context: ResolvedContext
  variables: Record<string, unknown>
}

export async function executeAction(action: AutomationAction, ctx: ActionContext): Promise<void> {
  switch (action.type) {
    case 'set_variable':  return executeSetVariable(action, ctx)
    case 'webhook':       return executeWebhook(action, ctx.context, ctx.env, ctx.clock, ctx.grantMedia)
    case 'send_mail':     return executeSendMail(action, ctx.context, ctx.env, ctx.grantMedia, ctx.emailProvider, { retryUntil: ctx.emailRetryUntil, clock: ctx.clock })
    case 'edit_field':    return executeEditField(action, ctx.entry, ctx.context, ctx.repository, ctx.seed, ctx.idGenerator)
    case 'create_entry':  return executeCreateEntry(action, ctx.entry, ctx.repository, ctx.getSeed, ctx.idGenerator, ctx.siteSettings)
    default: {
      const _exhaustive: never = action
      throw new Error(`unknown action type: ${(action as { type: string }).type}`)
    }
  }
}
