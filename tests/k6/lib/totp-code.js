// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// RFC 6238 TOTP (HMAC-SHA1, 30 s) without a crypto import: the caller passes the HMAC, so the k6
// scenarios (`k6/crypto`) and the runner that enrols the users (`node:crypto`) share one implementation.

export const TOTP_PERIOD_SECONDS = 30

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const TWO_POW_32 = 2 ** 32

/** Unpadded RFC 4648 base32, the form `POST /api/settings/mfa/enrolment` answers with. */
export function base32Decode(encoded) {
  const bytes = []
  let buffer = 0
  let bufferedBits = 0
  for (const char of encoded) {
    const value = BASE32_ALPHABET.indexOf(char)
    if (value < 0) throw new Error('Invalid base32 secret')
    buffer = (buffer << 5) | value
    bufferedBits += 5
    if (bufferedBits >= 8) {
      bufferedBits -= 8
      bytes.push((buffer >>> bufferedBits) & 0xff)
      buffer &= (1 << bufferedBits) - 1
    }
  }
  return new Uint8Array(bytes)
}

export function totpStepAt(unixSeconds) {
  return Math.floor(unixSeconds / TOTP_PERIOD_SECONDS)
}

/**
 * The code of one time step.
 * @param hmacSha1Hex `(key: ArrayBuffer, data: ArrayBuffer) => string`, the digest in hex.
 */
export function totpCode(hmacSha1Hex, secret, step, digits = 6) {
  const counter = new DataView(new ArrayBuffer(8))
  counter.setUint32(0, Math.floor(step / TWO_POW_32))
  counter.setUint32(4, step % TWO_POW_32)
  const mac = hmacSha1Hex(base32Decode(secret).buffer, counter.buffer)
  // Dynamic truncation, RFC 4226 §5.3: two hex characters per digest byte.
  const offset = parseInt(mac.slice(-1), 16)
  const truncated = parseInt(mac.slice(offset * 2, offset * 2 + 8), 16) & 0x7fffffff
  return String(truncated % 10 ** digits).padStart(digits, '0')
}
