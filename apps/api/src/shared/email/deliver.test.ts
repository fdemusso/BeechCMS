// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmailSendError, type OutboundEmail } from '@beechcms/core'
import { deliverEmail, loggableReason } from './deliver'

const MESSAGE = { from: 'Site <noreply@example.com>', to: ['ann@example.com'], subject: 'Hi', html: '<p>Hi</p>' }
const busy = (retryAfterSeconds?: number) => new EmailSendError('HTTP 503', { temporary: true, retryAfterSeconds })

describe('deliverEmail', () => {
  let now: number
  let waits: number[]
  let send: ReturnType<typeof vi.fn<(email: OutboundEmail) => Promise<void>>>

  beforeEach(() => {
    now = 1_000_000
    waits = []
    send = vi.fn(async () => {})
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const deliver = (retryUntil?: number) => deliverEmail({ send }, MESSAGE, {
    clock: { now: () => now, nowSeconds: () => Math.floor(now / 1000) },
    wait: async (milliseconds) => { waits.push(milliseconds); now += milliseconds },
    ...(retryUntil === undefined ? {} : { retryUntil }),
  })

  it('a temporary failure is tried again with the same key until the email leaves', async () => {
    send.mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy())

    await deliver()

    const keys = send.mock.calls.map(([email]) => email.idempotencyKey)
    expect(keys).toHaveLength(3)
    expect(new Set(keys).size).toBe(1)
    expect(waits).toEqual([1000, 3000])
  })

  it('two emails with the same content carry different keys', async () => {
    await deliver()

    await deliver()

    const [first, second] = send.mock.calls.map(([email]) => email.idempotencyKey)
    expect(first).not.toBe(second)
  })

  it('stops after three attempts and says how many it made', async () => {
    send.mockRejectedValue(busy())

    const delivery = deliver()

    await expect(delivery).rejects.toThrow('HTTP 503 (attempts: 3)')
    expect(send).toHaveBeenCalledTimes(3)
  })

  it.each([
    ['a plain error', new Error('refused')],
    ['an EmailSendError that is not temporary', new EmailSendError('refused', { temporary: false })],
  ])('%s is not tried again', async (_label, error) => {
    send.mockRejectedValue(error)

    const delivery = deliver()

    await expect(delivery).rejects.toThrow('refused (attempts: 1)')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('waits as long as the service asks', async () => {
    send.mockRejectedValueOnce(busy(7))

    await deliver()

    expect(waits).toEqual([7000])
  })

  it('gives up at once when the service asks for a wait longer than the time left', async () => {
    send.mockRejectedValue(busy(60))

    const delivery = deliver()

    await expect(delivery).rejects.toThrow('(attempts: 1)')
    expect(waits).toEqual([])
  })

  it('makes the first attempt even when the time for retries is over', async () => {
    await deliver(now - 1)

    expect(send).toHaveBeenCalledTimes(1)
  })

  it('a service that never answers fails after 8 seconds and is not asked again', async () => {
    vi.useFakeTimers()
    send.mockReturnValue(new Promise(() => {}))

    const delivery = expect(deliver()).rejects.toThrow('No answer from the email service within 8 seconds (attempts: 1)')
    await vi.advanceTimersByTimeAsync(8000)

    await delivery
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('loggableReason', () => {
  it.each([
    ['an address', 'refused <ann@example.com> today', 'refused [removed] today'],
    ['an encoded address', 'GET /to/ann%40example.com failed', 'GET [removed] failed'],
    ['a link', 'bad html https://x.test/admin/reset-password?token=abc', 'bad html [removed]'],
    ['a relative link', 'bad /admin/reset-password?token=abc', 'bad [removed]'],
  ])('removes %s', (_label, text, expected) => {
    const reason = loggableReason(new Error(text))

    expect(reason).toBe(expected)
  })
})
