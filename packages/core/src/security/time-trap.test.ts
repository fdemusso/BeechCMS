// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { describe, it, expect } from 'vitest'
import type { IClock } from '../common/clock.js'
import { generateTimeTrapToken, verifyTimeTrapToken } from './time-trap.js'

function clockAtSeconds(seconds: number): IClock {
  return { now: () => seconds * 1000, nowSeconds: () => seconds }
}

describe('Time Trap Security Tokens', () => {
  const SECRET = 'super-secret-key-for-time-trap-testing-12345'
  const NOW = 1_700_000_000
  const clock = clockAtSeconds(NOW)

  it('generates and verifies a valid token within time bounds', async () => {
    const t0 = NOW - 2 // 2 seconds ago
    const token = await generateTimeTrapToken(SECRET, clock, t0)
    expect(token).toMatch(/^t0_\d+\.[0-9a-f]{64}$/)

    const result = await verifyTimeTrapToken(token, SECRET, clock, 1.5, 3600)
    expect(result.valid).toBe(true)
    expect(result.elapsedSeconds).toBeGreaterThanOrEqual(1.5)
  })

  it('stamps a generated token from the injected clock', async () => {
    const token = await generateTimeTrapToken(SECRET, clock)

    expect(token).toMatch(/^t0_1700000000\.[0-9a-f]{64}$/)
  })

  it('measures elapsed time against the injected clock, not the wall clock', async () => {
    const token = await generateTimeTrapToken(SECRET, clock, NOW)

    const result = await verifyTimeTrapToken(token, SECRET, clockAtSeconds(NOW + 10), 1.5, 3600)

    expect(result.valid).toBe(true)
    expect(result.elapsedSeconds).toBe(10)
  })

  it('rejects submissions that are too fast (< minDeltaSeconds)', async () => {
    const t0 = NOW // 0 seconds ago (bot submission)
    const token = await generateTimeTrapToken(SECRET, clock, t0)

    const result = await verifyTimeTrapToken(token, SECRET, clock, 1.5, 3600)
    expect(result.valid).toBe(false)
    expect(result.reason).toContain('Submission too fast')
  })

  it('rejects expired tokens (> maxAgeSeconds)', async () => {
    const t0 = NOW - 4000 // 4000s ago
    const token = await generateTimeTrapToken(SECRET, clock, t0)

    const result = await verifyTimeTrapToken(token, SECRET, clock, 1.5, 3600)
    expect(result.valid).toBe(false)
    expect(result.reason).toContain('Token expired')
  })

  it('rejects tokens with forged payloads / invalid signatures', async () => {
    const t0 = NOW - 5
    const token = await generateTimeTrapToken(SECRET, clock, t0)
    const [payload, sig] = token.split('.')

    // Forged timestamp in payload
    const forgedToken = `t0_${t0 - 10}.${sig}`
    const result = await verifyTimeTrapToken(forgedToken, SECRET, clock, 1.5, 3600)
    expect(result.valid).toBe(false)
    expect(result.reason).toContain('signature')
  })

  it('rejects tokens signed with a different secret', async () => {
    const t0 = NOW - 5
    const token = await generateTimeTrapToken('wrong-secret-key', clock, t0)

    const result = await verifyTimeTrapToken(token, SECRET, clock, 1.5, 3600)
    expect(result.valid).toBe(false)
    expect(result.reason).toContain('signature')
  })

  it('rejects malformed or empty token strings', async () => {
    const invalidInputs = ['', 'invalid-format', 't0_12345', 't0_notanumber.deadbeef', null as any, undefined as any]
    for (const input of invalidInputs) {
      const result = await verifyTimeTrapToken(input, SECRET, clock, 1.5, 3600)
      expect(result.valid).toBe(false)
    }
  })

  it('accepts a signature only in the lowercase hex form it was issued in', async () => {
    // A pair with a leading zero has the most alternative spellings, so the token is picked to carry one.
    let t0 = NOW - 5
    let pairs: string[] = []
    let zeroLed = -1
    let payload = ''
    while (zeroLed === -1) {
      const [head, sig] = (await generateTimeTrapToken(SECRET, clock, --t0)).split('.')
      payload = head
      pairs = sig.match(/.{2}/g) ?? []
      zeroLed = pairs.findIndex((pair) => /^0[1-9a-f]$/.test(pair))
    }
    const digit = pairs[zeroLed][1]
    const withPair = (replacement: string) => pairs.map((pair, i) => (i === zeroLed ? replacement : pair)).join('')
    const signature = pairs.join('')
    const otherForms = [
      signature.toUpperCase(),
      withPair(`${digit}g`),
      withPair(`+${digit}`),
      withPair(` ${digit}`),
      `${signature.slice(0, 2)}\n${signature.slice(2)}`,
    ]

    const results = await Promise.all(otherForms.map((form) => verifyTimeTrapToken(`${payload}.${form}`, SECRET, clock)))

    expect(results.map((result) => result.valid)).toEqual(otherForms.map(() => false))
    expect((await verifyTimeTrapToken(`${payload}.${signature}`, SECRET, clock)).valid).toBe(true)
  })
})
