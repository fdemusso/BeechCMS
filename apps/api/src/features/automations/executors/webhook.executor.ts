// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isPrivateHost, SystemClock, type AutomationAction, type IClock } from '@beechcms/core'
import { signWebhookBody } from '@beechcms/core/webhook-crypto'
import type { ResolvedContext } from '../evaluator/context-resolver'
import type { DeliveryMediaGrantor } from '../../../shared/services/media/delivery-media-grants'
import { interpolate } from '../engine/automation-runner.utils'

type WebhookAction = Extract<AutomationAction, { type: 'webhook' }>

const WEBHOOK_TIMEOUT_MS = 8_000

let warnedNoSecret = false

// The schema check runs only at save time; this is the last gate before the request leaves the Worker.
function assertPublicHttpsUrl(rawUrl: string): void {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('Webhook URL blocked: not a valid URL')
  }
  if (parsed.protocol !== 'https:') throw new Error('Webhook URL blocked: HTTPS required')
  if (isPrivateHost(parsed.hostname)) throw new Error('Webhook URL blocked: private or internal host')
}

function clearTextHeaders(headers: WebhookAction['headers']): Record<string, string> {
  const clear: Record<string, string> = {}
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (typeof value !== 'string') {
      throw new Error(`Webhook header "${name}" cannot be decrypted: PRIVACY_MASTER_KEY is missing or has changed`)
    }
    clear[name] = value
  }
  return clear
}

export async function executeWebhook(
  action: WebhookAction,
  context: ResolvedContext,
  env: Record<string, string | undefined>,
  clock: IClock = SystemClock,
  grantMedia?: DeliveryMediaGrantor,
): Promise<void> {
  // The local flow stack delivers to a plain-HTTP webhook sink on localhost, so development skips the gate.
  if (env.ENV !== 'development') assertPublicHttpsUrl(action.url)
  const headers = clearTextHeaders(action.headers)

  // Fetch forbids a body on GET, so a GET webhook carries none and signs the empty payload.
  const isGet = action.method === 'GET'
  const rendered = isGet ? undefined : interpolate(action.body_template ?? '{}', context, { escape: 'json' })
  // Granted before signing: the signature covers the body exactly as the receiver gets it.
  const body = rendered === undefined || !grantMedia ? rendered : await grantMedia(rendered)

  const secret = env.WEBHOOK_SECRET
  let signatureHeader: Record<string, string> = {}
  if (secret) {
    signatureHeader = { 'X-BeechCMS-Signature': await signWebhookBody(body ?? '', secret, clock.nowSeconds()) }
  } else if (!warnedNoSecret) {
    warnedNoSecret = true
    console.warn('[webhook] WEBHOOK_SECRET not set — outgoing webhooks are unsigned')
  }

  try {
    const response = await fetch(action.url, {
      method: action.method ?? 'POST',
      headers: {
        ...(isGet ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
        ...signatureHeader,
      },
      ...(body === undefined ? {} : { body }),
      // A 3xx would send the request to a Location the host check never saw; it surfaces as a non-ok failure.
      redirect: 'manual',
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    })

    if (!response.ok) {
      throw new Error(`Webhook ${action.url} responded ${response.status}`)
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new Error(`Webhook ${action.url} timed out after ${WEBHOOK_TIMEOUT_MS}ms`)
    }
    throw err
  }
}
