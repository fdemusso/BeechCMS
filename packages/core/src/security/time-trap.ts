// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { IClock } from '../common/clock.js'

/** The one written form of a signature. A token is marked used by its text, so no other spelling may verify. */
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/

async function getHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

export async function generateTimeTrapToken(
  secret: string,
  clock: IClock,
  timestampSeconds?: number
): Promise<string> {
  const t0 = timestampSeconds ?? clock.nowSeconds()
  const payload = `t0_${t0}`
  const key = await getHmacKey(secret)
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  const sigHex = Array.from(new Uint8Array(signature)).map(b => b.toString(16).padStart(2, '0')).join('')
  return `${payload}.${sigHex}`
}

export async function verifyTimeTrapToken(
  token: string,
  secret: string,
  clock: IClock,
  minDeltaSeconds: number = 1.5,
  maxAgeSeconds: number = 3600
): Promise<{ valid: boolean; reason?: string; elapsedSeconds?: number }> {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'Missing or invalid token format' }
  }
  const parts = token.split('.')
  if (parts.length !== 2) {
    return { valid: false, reason: 'Malformed token structure' }
  }
  const [payload, sigHex] = parts
  if (!payload.startsWith('t0_')) {
    return { valid: false, reason: 'Invalid token prefix' }
  }

  const t0 = Number.parseInt(payload.slice(3), 10)
  if (!Number.isFinite(t0)) {
    return { valid: false, reason: 'Invalid timestamp value' }
  }

  if (!SIGNATURE_PATTERN.test(sigHex)) {
    return { valid: false, reason: 'Invalid signature encoding' }
  }

  const key = await getHmacKey(secret)
  const sigBytes = Uint8Array.from({ length: 32 }, (_, i) => Number.parseInt(sigHex.slice(i * 2, i * 2 + 2), 16))
  const isValidSig = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(payload))
  if (!isValidSig) {
    return { valid: false, reason: 'Cryptographic signature mismatch' }
  }

  const now = clock.now() / 1000
  const elapsed = now - t0

  if (elapsed < minDeltaSeconds) {
    return { valid: false, reason: `Submission too fast (${elapsed.toFixed(2)}s < ${minDeltaSeconds}s)`, elapsedSeconds: elapsed }
  }
  if (elapsed > maxAgeSeconds) {
    return { valid: false, reason: `Token expired (${elapsed.toFixed(0)}s > ${maxAgeSeconds}s)`, elapsedSeconds: elapsed }
  }

  return { valid: true, elapsedSeconds: elapsed }
}
