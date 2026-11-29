// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it } from 'vitest'
import { FixedClock, TEST_JWT_SECRET } from '@beechcms/testing'
import { JoseTokenService } from './jwt-token.service'
import { JoseLoginChallengeService, LOGIN_CHALLENGE_TTL_SECONDS } from './login-challenge'

const USER_ID = 'user-challenge-1'
const START_MS = Date.UTC(2026, 0, 1)
const OTHER_JWT_SECRET = 'another_secret_that_is_32_bytes_long_!!'

describe('JoseLoginChallengeService', () => {
  let clock: FixedClock
  let challenges: JoseLoginChallengeService

  beforeEach(() => {
    clock = new FixedClock(START_MS)
    challenges = new JoseLoginChallengeService(TEST_JWT_SECRET, clock)
  })

  it('an issued challenge verifies to its user id, and verifies again the same way', async () => {
    const challenge = await challenges.issue(USER_ID)

    const results = [await challenges.verify(challenge), await challenges.verify(challenge)]

    expect(results).toEqual([USER_ID, USER_ID])
  })

  it('a challenge is null at exactly TTL seconds after issue and still resolves one second before', async () => {
    const challenge = await challenges.issue(USER_ID)

    clock.advance((LOGIN_CHALLENGE_TTL_SECONDS - 1) * 1000)
    const justBeforeExpiry = await challenges.verify(challenge)
    clock.advance(1000)
    const atExpiry = await challenges.verify(challenge)

    expect([justBeforeExpiry, atExpiry]).toEqual([USER_ID, null])
  })

  it('a challenge with one signature character changed is null', async () => {
    const challenge = await challenges.issue(USER_ID)
    const lastCharacter = challenge.slice(-1)
    const tampered = challenge.slice(0, -1) + (lastCharacter === 'A' ? 'B' : 'A')

    const result = await challenges.verify(tampered)

    expect(result).toBeNull()
  })

  it('a challenge issued with another JWT secret is null', async () => {
    const foreign = await new JoseLoginChallengeService(OTHER_JWT_SECRET, clock).issue(USER_ID)

    const result = await challenges.verify(foreign)

    expect(result).toBeNull()
  })

  it('an access token over the same secret is refused as a challenge', async () => {
    const accessToken = await new JoseTokenService(TEST_JWT_SECRET, {}, clock).issue({ sub: USER_ID, email: 'a@example.com' })

    const result = await challenges.verify(accessToken)

    expect(result).toBeNull()
  })

  it('a challenge is refused by JoseTokenService.verify over the same secret', async () => {
    const challenge = await challenges.issue(USER_ID)

    // Regression guard: a challenge must never work as a bearer token.
    const claims = await new JoseTokenService(TEST_JWT_SECRET, {}, clock).verify(challenge)

    expect(claims).toBeNull()
  })

  it.each(['', 'abc', 'a.b.c'])('malformed input %j is null and never throws', async (malformed) => {
    const result = await challenges.verify(malformed)

    expect(result).toBeNull()
  })
})
