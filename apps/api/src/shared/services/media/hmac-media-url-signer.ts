// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { MEDIA_GRANT_MAX_TTL_SECONDS, MEDIA_SIGNING_KEYS_MAX, type IClock, type IMediaUrlSigner, type MediaUrlSignature } from '@beechcms/core'

/**
 * Length of one signing window. A grant expires at the end of the window after the one it was minted in, so it
 * lives between 15 and 30 minutes, and every grant for a key minted in the same window is the same URL (the
 * browser cache keeps working across page loads).
 */
export const MEDIA_URL_WINDOW_SECONDS = 15 * 60

/** Id of the key derived from `JWT_SECRET`, used when `MEDIA_SIGNING_KEYS` is not set. */
export const DEFAULT_MEDIA_KEY_ID = 'default'

/** A named signing key. The id travels in the grant, so the verifier knows which secret to check it with. */
export interface MediaSigningKey {
  id: string
  secret: string
}

const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/
const MIN_SECRET_LENGTH = 16

/**
 * Reads `MEDIA_SIGNING_KEYS`: comma-separated `id:secret` entries, the first one signs and every one verifies
 * (CloudFront key groups and Cloud CDN signing keys work the same way). The id is split off at the first `:`,
 * so a secret may contain colons. Without it, one key `default` is derived from `JWT_SECRET`; without either
 * there is no signer and private files stay unreadable. Throws on a malformed list: a typo must not silently
 * revoke every grant or leave a key out of rotation.
 */
export function resolveMediaSigningKeys(env: { MEDIA_SIGNING_KEYS?: string; JWT_SECRET?: string }): MediaSigningKey[] {
  const raw = env.MEDIA_SIGNING_KEYS?.trim()
  if (!raw) return env.JWT_SECRET ? [{ id: DEFAULT_MEDIA_KEY_ID, secret: env.JWT_SECRET }] : []
  const keys = raw.split(',').map((entry) => {
    const separator = entry.indexOf(':')
    const id = entry.slice(0, Math.max(separator, 0)).trim()
    const secret = entry.slice(separator + 1).trim()
    if (separator < 0 || !KEY_ID_PATTERN.test(id)) throw new Error('MEDIA_SIGNING_KEYS: each entry must be "id:secret" with an id of 1-32 letters, digits, "-" or "_"')
    if (secret.length < MIN_SECRET_LENGTH) throw new Error(`MEDIA_SIGNING_KEYS: the secret of key "${id}" must be at least ${MIN_SECRET_LENGTH} characters`)
    return { id, secret }
  })
  if (keys.length > MEDIA_SIGNING_KEYS_MAX) throw new Error(`MEDIA_SIGNING_KEYS: at most ${MEDIA_SIGNING_KEYS_MAX} keys are allowed`)
  if (new Set(keys.map((key) => key.id)).size !== keys.length) throw new Error('MEDIA_SIGNING_KEYS: key ids must be unique')
  return keys
}

/** The signer for this environment, or `null` when no key is configured (fail closed). */
export function createMediaUrlSigner(env: { MEDIA_SIGNING_KEYS?: string; JWT_SECRET?: string }, clock: IClock): HmacMediaUrlSigner | null {
  const keys = resolveMediaSigningKeys(env)
  return keys.length > 0 ? new HmacMediaUrlSigner(keys, clock) : null
}

// Domain separation: each signing key is derived from its secret under its own label, so a media grant can never
// be replayed as, or forged from, any other signature the API issues with the same secret.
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

// The key id is part of the signed payload, so a grant cannot be moved to another key id.
function payload(kid: string, key: string, expiresAt: number): Uint8Array {
  return encoder.encode(`${kid}:${expiresAt}:${key}`)
}

export class HmacMediaUrlSigner implements IMediaUrlSigner {
  private readonly keys: ReadonlyMap<string, string>
  private readonly signingKey: MediaSigningKey

  /** `keys` is ordered: the first one signs, every one verifies. */
  constructor(keys: readonly MediaSigningKey[], private readonly clock: IClock) {
    if (keys.length === 0) throw new Error('HmacMediaUrlSigner needs at least one key')
    this.signingKey = keys[0]
    this.keys = new Map(keys.map((key) => [key.id, key.secret]))
  }

  private nowSeconds(): number {
    return Math.floor(this.clock.now() / 1000)
  }

  async sign(key: string, options?: { ttlSeconds?: number }): Promise<MediaUrlSignature> {
    // Expiry is rounded up to a window boundary, so a grant never lives less than its TTL.
    const ttl = options?.ttlSeconds === undefined ? MEDIA_URL_WINDOW_SECONDS : Math.min(Math.max(options.ttlSeconds, 0), MEDIA_GRANT_MAX_TTL_SECONDS)
    const expiresAt = (Math.floor((this.nowSeconds() + ttl) / MEDIA_URL_WINDOW_SECONDS) + 1) * MEDIA_URL_WINDOW_SECONDS
    const { id, secret } = this.signingKey
    const mac = await crypto.subtle.sign('HMAC', await deriveKey(secret), payload(id, key, expiresAt))
    return { kid: id, exp: String(expiresAt), sig: toBase64Url(mac) }
  }

  async remainingSeconds(key: string, signature: Partial<MediaUrlSignature>): Promise<number | null> {
    // The kid picks exactly one secret: an unknown or removed key id is refused before any signature work.
    const { kid = '' } = signature
    const secret = this.keys.get(kid)
    if (secret === undefined || !signature.exp || !/^\d{1,12}$/.test(signature.exp) || !signature.sig) return null
    const expiresAt = Number(signature.exp)
    const remaining = expiresAt - this.nowSeconds()
    if (remaining <= 0) return null
    // No grant is minted for longer than this, so a longer one was not minted by this API.
    if (remaining > MEDIA_GRANT_MAX_TTL_SECONDS + MEDIA_URL_WINDOW_SECONDS) return null
    const mac = fromBase64Url(signature.sig)
    if (!mac) return null
    // subtle.verify compares in constant time.
    const valid = await crypto.subtle.verify('HMAC', await deriveKey(secret), mac, payload(kid, key, expiresAt))
    return valid ? remaining : null
  }
}
