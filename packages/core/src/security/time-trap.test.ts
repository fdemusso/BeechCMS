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
})
