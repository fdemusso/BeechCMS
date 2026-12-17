// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { FixedClock } from '@beechcms/testing'
import { MEDIA_GRANT_MAX_TTL_SECONDS } from '@beechcms/core'
import { HmacMediaUrlSigner, MEDIA_URL_WINDOW_SECONDS, createMediaUrlSigner, resolveMediaSigningKeys } from './hmac-media-url-signer'

const KEY = '1767225600-a1b2c3d4-passport.png'
const WINDOW_MS = MEDIA_URL_WINDOW_SECONDS * 1000

describe('HmacMediaUrlSigner', () => {
  let clock: FixedClock
  let signer: HmacMediaUrlSigner

  beforeEach(() => {
    clock = new FixedClock(Date.UTC(2026, 0, 1))
    signer = new HmacMediaUrlSigner([{ id: 'k1', secret: 'test-secret' }], clock)
  })

  it('accepts a grant it minted for the same key', async () => {
    const grant = await signer.sign(KEY)

    const remaining = await signer.remainingSeconds(KEY, grant)

    // Minted at the start of a window: the grant runs to the end of the next one.
    expect(remaining).toBe(2 * MEDIA_URL_WINDOW_SECONDS)
  })

  it('mints the same grant for a key throughout one window, so the browser cache keeps working', async () => {
    const first = await signer.sign(KEY)
    clock.advance(WINDOW_MS - 1000)

    const later = await signer.sign(KEY)

    expect(later).toEqual(first)
  })

  it('refuses a grant once it has expired', async () => {
    const grant = await signer.sign(KEY)
    clock.advance(2 * WINDOW_MS)

    const remaining = await signer.remainingSeconds(KEY, grant)

    expect(remaining).toBeNull()
  })

  it('refuses a grant minted for another key', async () => {
    const grant = await signer.sign('1767225600-a1b2c3d4-other.png')

    const remaining = await signer.remainingSeconds(KEY, grant)

    expect(remaining).toBeNull()
  })

  it('refuses a grant whose expiry was moved forward', async () => {
    const grant = await signer.sign(KEY)

    const remaining = await signer.remainingSeconds(KEY, { ...grant, exp: String(Number(grant.exp) + MEDIA_URL_WINDOW_SECONDS) })

    expect(remaining).toBeNull()
  })

  it('refuses a grant minted with another secret', async () => {
    const grant = await new HmacMediaUrlSigner([{ id: 'k1', secret: 'other-secret' }], clock).sign(KEY)

    const remaining = await signer.remainingSeconds(KEY, grant)

    expect(remaining).toBeNull()
  })

  it('refuses malformed or missing grant parameters without throwing', async () => {
    const grant = await signer.sign(KEY)
    const malformed = [{}, { exp: grant.exp }, { sig: grant.sig }, { exp: 'soon', sig: grant.sig }, { exp: grant.exp, sig: 'not-base64url!' }]

    for (const candidate of malformed) {
      expect(await signer.remainingSeconds(KEY, candidate), JSON.stringify(candidate)).toBeNull()
    }
  })

  describe('with a time to live', () => {
    it('mints a grant that lives at least that long and less than one window more', async () => {
      const grant = await signer.sign(KEY, { ttlSeconds: MEDIA_GRANT_MAX_TTL_SECONDS })

      const remaining = await signer.remainingSeconds(KEY, grant)

      expect(remaining).toBeGreaterThanOrEqual(MEDIA_GRANT_MAX_TTL_SECONDS)
      expect(remaining).toBeLessThanOrEqual(MEDIA_GRANT_MAX_TTL_SECONDS + MEDIA_URL_WINDOW_SECONDS)
    })

    it('stops honouring it once the time to live has passed', async () => {
      const grant = await signer.sign(KEY, { ttlSeconds: MEDIA_GRANT_MAX_TTL_SECONDS })
      clock.advance((MEDIA_GRANT_MAX_TTL_SECONDS + MEDIA_URL_WINDOW_SECONDS) * 1000)

      expect(await signer.remainingSeconds(KEY, grant)).toBeNull()
    })

    it('never mints a grant longer than the maximum lifetime, whatever time is asked for', async () => {
      const grant = await signer.sign(KEY, { ttlSeconds: 365 * 24 * 60 * 60 })

      const remaining = await signer.remainingSeconds(KEY, grant)

      expect(remaining).toBeLessThanOrEqual(MEDIA_GRANT_MAX_TTL_SECONDS + MEDIA_URL_WINDOW_SECONDS)
    })

    it('refuses a correctly signed grant that outlives the maximum lifetime', async () => {
      // Minted by a signer whose clock runs two days ahead, so it is genuine but expires beyond the maximum.
      const ahead = new FixedClock(clock.now() + 2 * 24 * 60 * 60 * 1000)
      const grant = await new HmacMediaUrlSigner([{ id: 'k1', secret: 'test-secret' }], ahead).sign(KEY)

      expect(await signer.remainingSeconds(KEY, grant)).toBeNull()
    })
  })

  describe('signing keys', () => {
    const OLD = { id: 'old', secret: 'old-secret-0123456789' }
    const NEW = { id: 'new', secret: 'new-secret-0123456789' }
    const signerWith = (...keys: Array<{ id: string; secret: string }>) => new HmacMediaUrlSigner(keys, clock)

    it('signs with the first key and names it in the grant', async () => {
      const grant = await signerWith(NEW, OLD).sign(KEY)

      expect(grant.kid).toBe('new')
      expect(await signerWith(NEW).remainingSeconds(KEY, grant)).not.toBeNull()
      expect(await signerWith(OLD).remainingSeconds(KEY, grant)).toBeNull()
    })

    it('verifies a grant signed with any configured key', async () => {
      const oldGrant = await signerWith(OLD).sign(KEY)
      const rotated = signerWith(NEW, OLD)

      expect(await rotated.remainingSeconds(KEY, oldGrant)).not.toBeNull()
      expect(await rotated.remainingSeconds(KEY, await rotated.sign(KEY))).not.toBeNull()
    })

    it('refuses a grant whose key was removed', async () => {
      const oldGrant = await signerWith(OLD, NEW).sign(KEY)

      expect(await signerWith(NEW).remainingSeconds(KEY, oldGrant)).toBeNull()
    })

    it('refuses a grant with an unknown, missing or tampered key id', async () => {
      const grant = await signerWith(OLD, NEW).sign(KEY)
      const verifier = signerWith(OLD, NEW)

      expect(await verifier.remainingSeconds(KEY, { ...grant, kid: 'other' })).toBeNull()
      expect(await verifier.remainingSeconds(KEY, { ...grant, kid: 'new' })).toBeNull()
      expect(await verifier.remainingSeconds(KEY, { ...grant, kid: '__proto__' })).toBeNull()
      expect(await verifier.remainingSeconds(KEY, { exp: grant.exp, sig: grant.sig })).toBeNull()
    })

    it('refuses a signer without keys', () => {
      expect(() => new HmacMediaUrlSigner([], clock)).toThrow()
    })
  })
})

describe('resolveMediaSigningKeys', () => {
  const A = 'a:secret-a-0123456789'
  const B = 'b:secret-b-0123456789'

  it('derives one key "default" from JWT_SECRET when the list is unset or blank', () => {
    expect(resolveMediaSigningKeys({ JWT_SECRET: 'jwt' })).toEqual([{ id: 'default', secret: 'jwt' }])
    expect(resolveMediaSigningKeys({ JWT_SECRET: 'jwt', MEDIA_SIGNING_KEYS: '  ' })).toEqual([{ id: 'default', secret: 'jwt' }])
  })

  it('has no key, and so no signer, without a list and without JWT_SECRET', () => {
    expect(resolveMediaSigningKeys({})).toEqual([])
    expect(createMediaUrlSigner({}, new FixedClock(0))).toBeNull()
  })

  it('keeps the order of the list and lets a secret contain colons', () => {
    expect(resolveMediaSigningKeys({ MEDIA_SIGNING_KEYS: `${A}, b:with:colons-0123456789` })).toEqual([
      { id: 'a', secret: 'secret-a-0123456789' },
      { id: 'b', secret: 'with:colons-0123456789' },
    ])
  })

  it('does not use JWT_SECRET once a list is set', () => {
    expect(resolveMediaSigningKeys({ JWT_SECRET: 'jwt', MEDIA_SIGNING_KEYS: A })).toEqual([{ id: 'a', secret: 'secret-a-0123456789' }])
  })

  it.each([
    ['an entry without an id', 'just-a-secret-0123456789'],
    ['an invalid id', 'bad id:secret-0123456789'],
    ['an empty id', ':secret-0123456789'],
    ['a short secret', 'a:short'],
    ['more than 3 keys', `${A},${B},c:secret-c-0123456789,d:secret-d-0123456789`],
    ['a duplicate id', `${A},a:secret-other-0123456789`],
    ['an empty entry', `${A},`],
  ])('throws on %s', (_name, value) => {
    expect(() => resolveMediaSigningKeys({ MEDIA_SIGNING_KEYS: value })).toThrow(/MEDIA_SIGNING_KEYS/)
  })
})
