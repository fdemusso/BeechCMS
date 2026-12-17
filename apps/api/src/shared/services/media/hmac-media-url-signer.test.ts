// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { FixedClock } from '@beechcms/testing'
import { MEDIA_GRANT_MAX_TTL_SECONDS } from '@beechcms/core'
import { HmacMediaUrlSigner, MEDIA_URL_WINDOW_SECONDS } from './hmac-media-url-signer'

const KEY = '1767225600-a1b2c3d4-passport.png'
const WINDOW_MS = MEDIA_URL_WINDOW_SECONDS * 1000

describe('HmacMediaUrlSigner', () => {
  let clock: FixedClock
  let signer: HmacMediaUrlSigner

  beforeEach(() => {
    clock = new FixedClock(Date.UTC(2026, 0, 1))
    signer = new HmacMediaUrlSigner('test-secret', clock)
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
    const grant = await new HmacMediaUrlSigner('other-secret', clock).sign(KEY)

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
      const grant = await new HmacMediaUrlSigner('test-secret', ahead).sign(KEY)

      expect(await signer.remainingSeconds(KEY, grant)).toBeNull()
    })
  })
})
