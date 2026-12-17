// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { IClock, IMediaUrlSigner, MediaUrlSignature } from '@beechcms/core'

/**
 * Length of one signing window. A grant expires at the end of the window after the one it was minted in, so it
 * lives between 15 and 30 minutes, and every grant for a key minted in the same window is the same URL (the
 * browser cache keeps working across page loads).
 */
export const MEDIA_URL_WINDOW_SECONDS = 15 * 60

// Domain separation: the signing key is derived from JWT_SECRET under its own label, so a media grant can never
// be replayed as, or forged from, any other signature the API issues with that secret.
const KEY_LABEL = 'beech:media-url:v1'
const encoder = new TextEncoder()
const derivedKeys = new Map<string, Promise<CryptoKey>>()

function deriveKey(secret: string): Promise<CryptoKey> {
  let key = derivedKeys.get(secret)
  if (!key) {
    key = (async () => {
      const root = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      const derived = await crypto.subtle.sign('HMAC', root, encoder.encode(KEY_LABEL))
      return crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
    })()
    derivedKeys.set(secret, key)
  }
  return key
}

function toBase64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(value)) return null
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '=')
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

function payload(key: string, expiresAt: number): Uint8Array {
  return encoder.encode(`${expiresAt}:${key}`)
}

export class HmacMediaUrlSigner implements IMediaUrlSigner {
  constructor(private readonly secret: string, private readonly clock: IClock) {}

  private nowSeconds(): number {
    return Math.floor(this.clock.now() / 1000)
  }

  async sign(key: string): Promise<MediaUrlSignature> {
    const expiresAt = (Math.floor(this.nowSeconds() / MEDIA_URL_WINDOW_SECONDS) + 2) * MEDIA_URL_WINDOW_SECONDS
    const mac = await crypto.subtle.sign('HMAC', await deriveKey(this.secret), payload(key, expiresAt))
    return { exp: String(expiresAt), sig: toBase64Url(mac) }
  }

  async remainingSeconds(key: string, signature: Partial<MediaUrlSignature>): Promise<number | null> {
    if (!signature.exp || !/^\d{1,12}$/.test(signature.exp) || !signature.sig) return null
    const expiresAt = Number(signature.exp)
    const remaining = expiresAt - this.nowSeconds()
    if (remaining <= 0) return null
    const mac = fromBase64Url(signature.sig)
    if (!mac) return null
    // subtle.verify compares in constant time.
    const valid = await crypto.subtle.verify('HMAC', await deriveKey(this.secret), mac, payload(key, expiresAt))
    return valid ? remaining : null
  }
}
