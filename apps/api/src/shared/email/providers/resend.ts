// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { EmailSendError, type EmailProvider, type OutboundEmail } from '@beechcms/core'

/** Resend REST endpoint for sending emails. */
const RESEND_API_URL = 'https://api.resend.com/emails'
const REQUEST_TIMEOUT_MS = 6_000

/** Refusals other than a 5xx that a later attempt can get past. The other 429s are used-up quotas. */
const TEMPORARY_ERRORS = new Set(['rate_limit_exceeded', 'concurrent_idempotent_requests'])

/** `name` and `message` of an error body, empty when Resend, or something in front of it, answers otherwise. */
async function readError(response: Response): Promise<{ name: string; message: string }> {
  const body = await response.json<{ name?: unknown; message?: unknown } | null>().catch(() => null)
  return {
    name: typeof body?.name === 'string' ? body.name : '',
    message: typeof body?.message === 'string' ? body.message : '',
  }
}

function retryAfterSeconds(response: Response): number | undefined {
  const seconds = Number(response.headers.get('Retry-After') ?? Number.NaN)
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined
}

/**
 * Resend implementation of EmailProvider.
 *
 * This is the ONLY file in the email module that knows about Resend.
 * Every other file is completely unaware of which provider is active.
 * A project replaces it from outside, with `BeechConfig.emailProvider`.
 *
 * Resend API Documentation: https://resend.com/docs/api-reference/emails/send-email
 */
export class ResendEmailProvider implements EmailProvider {
  private readonly apiKey: string

  /** When `true`, an error quotes the explanation of Resend (development only). */
  private readonly isDev: boolean

  constructor(apiKey: string, isDev = false) {
    this.apiKey = apiKey
    this.isDev = isDev
  }

  /**
   * Sends the email via the Resend REST API (`POST /emails`).
   *
   * The idempotency key makes every failure safe to repeat: for 24 hours Resend answers a known key without sending
   * again. So a lost connection and a timeout are temporary here, as a 5xx is.
   *
   * @throws {EmailSendError} When Resend refuses the email or does not answer.
   */
  async send({ idempotencyKey, ...message }: OutboundEmail): Promise<void> {
    let response: Response
    try {
      response = await fetch(RESEND_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new EmailSendError('Resend did not answer', { temporary: true })
    }
    if (response.ok) return

    const { name, message: explanation } = await readError(response)
    const detail = [`HTTP ${response.status}`, name, this.isDev ? explanation : ''].filter(Boolean).join(' ')
    throw new EmailSendError(`Resend refused the email: ${detail}`, {
      temporary: response.status >= 500 || TEMPORARY_ERRORS.has(name),
      retryAfterSeconds: retryAfterSeconds(response),
    })
  }
}
