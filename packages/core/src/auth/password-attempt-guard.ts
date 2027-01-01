// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { IClock } from '../common/clock.js'
import { sha256hex } from '../engine/privacy/policies.js'
import type { AttemptLimit } from './attempt-limit.js'
import type { IPasswordAttemptRepository } from './password-attempt.repository.js'

/**
 * Cross-isolate bound on password checks per account, shared by sign-in and re-auth.
 * Ten per fifteen minutes: the default of the large identity providers, far below NIST's ceiling of 100.
 */
export const PASSWORD_ATTEMPT_LIMIT: AttemptLimit = { maxAttempts: 10, windowSeconds: 900 }

export type PasswordAttemptDecision =
  | { allowed: true }
  /** `isFirstRefusal` marks the one refusal per window that is worth telling the account owner about. */
  | { allowed: false; retryAfterSeconds: number; isFirstRefusal: boolean }

export interface IPasswordAttemptGuard {
  /** Spends one attempt for `email` before its password is checked. Unknown addresses are counted the same way. */
  reserve(email: string): Promise<PasswordAttemptDecision>
  /** Called once the account proved its password, or replaced it through a reset link. */
  clear(email: string): Promise<void>
  /** Deletes windows that have elapsed; returns how many. */
  pruneExpired(): Promise<number>
}

export interface PasswordAttemptGuardDependencies {
  repository: IPasswordAttemptRepository
  clock: IClock
  limit?: AttemptLimit
}

/** Same normalization as sign-in, so a change of case or padding never buys a fresh window. */
function accountKeyOf(email: string): Promise<string> {
  return sha256hex(email.trim().toLowerCase())
}

export class PasswordAttemptGuard implements IPasswordAttemptGuard {
  private readonly repository: IPasswordAttemptRepository
  private readonly clock: IClock
  private readonly limit: AttemptLimit

  constructor(dependencies: PasswordAttemptGuardDependencies) {
    this.repository = dependencies.repository
    this.clock = dependencies.clock
    this.limit = dependencies.limit ?? PASSWORD_ATTEMPT_LIMIT
  }

  async reserve(email: string): Promise<PasswordAttemptDecision> {
    const now = this.clock.nowSeconds()
    const reservation = await this.repository.reserve(await accountKeyOf(email), now, this.limit)
    if (reservation.allowed) return { allowed: true }
    return {
      allowed: false,
      retryAfterSeconds: Math.max(reservation.windowStartedAt + this.limit.windowSeconds - now, 1),
      isFirstRefusal: reservation.isFirstRefusal,
    }
  }

  async clear(email: string): Promise<void> {
    await this.repository.clear(await accountKeyOf(email))
  }

  pruneExpired(): Promise<number> {
    return this.repository.deleteExpired(this.clock.nowSeconds() - this.limit.windowSeconds)
  }
}
