// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Automation, AutomationAction, WebhookHeaderValue } from '@beechcms/core'
import type { AutomationActionBody } from './automations.schema'

type WebhookAction = Extract<AutomationAction, { type: 'webhook' }>

/** What a response carries of an action: a webhook shows the names of its headers, never a value. */
export type AutomationActionView =
  | Exclude<AutomationAction, WebhookAction>
  | (Omit<WebhookAction, 'headers'> & { headers?: Record<string, null> })

export type AutomationView = Omit<Automation, 'actions'> & { actions: AutomationActionView[] }

export function toAutomationView(automation: Automation): AutomationView {
  return {
    ...automation,
    actions: automation.actions.map((action): AutomationActionView => {
      if (action.type !== 'webhook') return action
      const { headers, ...rest } = action
      if (!headers) return rest
      return { ...rest, headers: Object.fromEntries(Object.keys(headers).map((name) => [name, null])) }
    }),
  }
}

/** A header sent without a value where none is stored for that URL. */
export class MissingHeaderValueError extends Error {
  constructor(readonly header: string) {
    super(`Header "${header}" needs a value: a stored one is kept only while the webhook URL stays the same.`)
  }
}

/**
 * Replaces each `null` header with the stored value. Only a webhook with the same URL can supply it: otherwise
 * whoever edits the automation could send the secret to an address of their own.
 */
export function restoreHeaderValues(actions: AutomationActionBody[], stored: readonly AutomationAction[]): AutomationAction[] {
  return actions.map((action, index): AutomationAction => {
    if (action.type !== 'webhook') return action
    const { headers, ...rest } = action
    if (!headers) return rest
    // The action in the same position first, for an automation that calls one URL twice.
    const sources = [stored[index], ...stored].filter(
      (candidate): candidate is WebhookAction => candidate?.type === 'webhook' && candidate.url === action.url,
    )
    const restored: Record<string, WebhookHeaderValue> = {}
    for (const [name, value] of Object.entries(headers)) {
      const source = sources.find((candidate) => Object.hasOwn(candidate.headers ?? {}, name))
      const kept = value ?? source?.headers?.[name]
      if (kept === undefined) throw new MissingHeaderValueError(name)
      restored[name] = kept
    }
    return { ...rest, headers: restored }
  })
}
