// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import crypto from 'k6/crypto'
import { totpCode, totpStepAt } from './totp-code.js'

const hmacSha1Hex = (key, data) => crypto.hmac('sha1', key, data, 'hex')

/** RFC 6238 Appendix B, SHA-1 rows: the ASCII secret `12345678901234567890`, 8 digits. */
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const RFC_VECTORS = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
]

/** Call from `setup()`: a wrong helper would otherwise read as a wall of 401s. */
export function assertTotpVectors() {
  for (const [time, expected] of RFC_VECTORS) {
    const actual = totpCode(hmacSha1Hex, RFC_SECRET, totpStepAt(time), expected.length)
    if (actual !== expected) throw new Error(`TOTP helper fails RFC 6238 at T=${time}: got ${actual}, expected ${expected}`)
  }
}

export function currentStep() {
  return totpStepAt(Date.now() / 1000)
}

export function codeAt(secret, step) {
  return totpCode(hmacSha1Hex, secret, step)
}

/** A well-formed code that no step the API could accept right now produces. */
export function wrongCode(secret) {
  const step = currentStep()
  const accepted = [-2, -1, 0, 1, 2].map((drift) => codeAt(secret, step + drift))
  let candidate = 0
  while (accepted.includes(String(candidate).padStart(6, '0'))) candidate++
  return String(candidate).padStart(6, '0')
}
