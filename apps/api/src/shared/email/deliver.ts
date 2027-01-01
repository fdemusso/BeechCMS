// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { SystemClock, SystemIdGenerator, type EmailProvider, type EmailSendError, type IClock, type IIdGenerator, type OutboundEmail } from '@beechcms/core'

const MAX_ATTEMPTS = 3
/** Before the second and the third attempt, unless the service asks for another wait. */
const PAUSES_MS = [1_000, 3_000]
/** A service that has not answered by then may have accepted the email, so it is not asked again. */
const ATTEMPT_TIMEOUT_MS = 8_000
/**
 * No attempt but the first starts later than this. Cloudflare cancels the background work of a request 30 seconds after
 * the response, so the last attempt and its log line must fit in what is left.
 */
export const EMAIL_RETRY_WINDOW_MS = 20_000
const MAX_REASON_LENGTH = 300

export interface DeliveryOptions {
  /** Timestamp in milliseconds after which no retry starts. Emails sent one after the other share it. */
  retryUntil?: number
  clock?: IClock
  idGenerator?: IIdGenerator
  wait?: (milliseconds: number) => Promise<void>
}

/** An email that did not leave. The message is safe to log: no address and no link. */
export class EmailNotSentError extends Error {
  constructor(reason: string, readonly attempts: number) {
    super(`${reason} (attempts: ${attempts})`)
    this.name = 'EmailNotSentError'
  }
}

const sleep = (milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds) })

/** By name, not `instanceof`: a project can end up with its own copy of `@beechcms/core`. */
function isTemporary(error: unknown): error is EmailSendError {
  return error instanceof Error && error.name === 'EmailSendError' && (error as EmailSendError).temporary === true
}

/** The text of an error without the words that can hold an address or a link, which for a reset is a credential. */
export function loggableReason(error: unknown): string {
  const text = error instanceof Error ? error.message : 'unknown error'
  return text
    .split(/\s/)
    .map((word) => (['@', '%40', '://', 'token='].some((mark) => word.includes(mark)) ? '[removed]' : word))
    .join(' ')
    .slice(0, MAX_REASON_LENGTH)
}

async function attempt(provider: EmailProvider, email: OutboundEmail): Promise<void> {
  let stopTimer = () => {}
  const timeout = new Promise<never>((_resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No answer from the email service within ${ATTEMPT_TIMEOUT_MS / 1000} seconds`)), ATTEMPT_TIMEOUT_MS)
    stopTimer = () => clearTimeout(timer)
  })
  try {
    await Promise.race([provider.send(email), timeout])
  } finally {
    stopTimer()
  }
}

/**
 * Sends one email, and tries again when the service reports a temporary failure. Every attempt carries the same
 * idempotency key.
 *
 * @throws {EmailNotSentError} When the email did not leave. Callers log it: nothing else does.
 */
export async function deliverEmail(
  provider: EmailProvider,
  message: Omit<OutboundEmail, 'idempotencyKey'>,
  { clock = SystemClock, idGenerator = SystemIdGenerator, retryUntil = clock.now() + EMAIL_RETRY_WINDOW_MS, wait = sleep }: DeliveryOptions = {},
): Promise<void> {
  const email: OutboundEmail = { ...message, idempotencyKey: idGenerator.uuid() }

  for (let attempts = 1; ; attempts++) {
    try {
      await attempt(provider, email)
      return
    } catch (error) {
      const giveUp = () => new EmailNotSentError(loggableReason(error), attempts)
      if (!isTemporary(error) || attempts === MAX_ATTEMPTS) throw giveUp()

      const { retryAfterSeconds } = error
      const pause = retryAfterSeconds === undefined ? PAUSES_MS[attempts - 1] : retryAfterSeconds * 1000
      if (clock.now() + pause > retryUntil) throw giveUp()
      await wait(pause)
    }
  }
}
