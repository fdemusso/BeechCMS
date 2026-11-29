// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { SignJWT, jwtVerify } from 'jose'
import type { IClock } from '@beechcms/core'

export const LOGIN_CHALLENGE_TTL_SECONDS = 300
/** JWT `typ` header; verify rejects any other. */
export const LOGIN_CHALLENGE_TYPE = 'beech-mfa-challenge+jwt'
/** HKDF `info`: domain-separates the challenge key from the access-token key. */
export const LOGIN_CHALLENGE_KEY_INFO = 'beech:mfa-login-challenge:v1'

const CHALLENGE_ALGORITHM = 'HS256' as const
const CHALLENGE_KEY_BITS = 256

export interface ILoginChallengeService {
  /** Proof that the password step passed for `userId`; grants nothing by itself. */
  issue(userId: string): Promise<string>
  /** The user id, or null on ANY failure (expired, tampered, foreign key, wrong type, malformed). Never throws. */
  verify(challenge: string): Promise<string | null>
}

/**
 * Stateless signed challenge. Its key is HKDF-derived from the JWT secret under its own label and the
 * token carries no `sub`, so it can never pass as an access token (and the reverse).
 */
export class JoseLoginChallengeService implements ILoginChallengeService {
  private keyPromise: Promise<Uint8Array> | null = null

  constructor(
    private readonly jwtSecret: string,
    private readonly clock: IClock,
  ) {}

  async issue(userId: string): Promise<string> {
    const issuedAtSeconds = this.clock.nowSeconds()
    return new SignJWT({ uid: userId })
      .setProtectedHeader({ alg: CHALLENGE_ALGORITHM, typ: LOGIN_CHALLENGE_TYPE })
      .setIssuedAt(issuedAtSeconds)
      .setExpirationTime(issuedAtSeconds + LOGIN_CHALLENGE_TTL_SECONDS)
      .sign(await this.getKey())
  }

  async verify(challenge: string): Promise<string | null> {
    try {
      const { payload } = await jwtVerify(challenge, await this.getKey(), {
        algorithms: [CHALLENGE_ALGORITHM],
        typ: LOGIN_CHALLENGE_TYPE,
        currentDate: new Date(this.clock.nowSeconds() * 1000),
      })
      if (payload.sub !== undefined) return null
      return typeof payload.uid === 'string' && payload.uid !== '' ? payload.uid : null
    } catch {
      return null
    }
  }

  private getKey(): Promise<Uint8Array> {
    this.keyPromise ??= this.deriveKey()
    return this.keyPromise
  }

  private async deriveKey(): Promise<Uint8Array> {
    const secretBytes = new TextEncoder().encode(this.jwtSecret)
    const material = await crypto.subtle.importKey('raw', secretBytes, 'HKDF', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode(LOGIN_CHALLENGE_KEY_INFO) },
      material,
      CHALLENGE_KEY_BITS,
    )
    return new Uint8Array(bits)
  }
}
