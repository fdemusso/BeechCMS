// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { AttemptLimit } from './attempt-limit.js'

export interface PasswordAttemptReservation {
  /** False when the window already held `limit.maxAttempts` attempts before this one. */
  allowed: boolean
  /** True only for the one attempt that found the window just filled, whatever runs in parallel. */
  isFirstRefusal: boolean
  /** Unix seconds when the current window opened. */
  windowStartedAt: number
}

/**
 * Durable fixed-window counter of password checks per account key, shared by every isolate.
 * Keys are opaque: the caller hashes them, the store never sees an address.
 */
export interface IPasswordAttemptRepository {
  /**
   * Counts one attempt for `accountKey` in one atomic write and reports whether it fits the window.
   * A window that started `limit.windowSeconds` or more ago restarts at this attempt.
   */
  reserve(accountKey: string, nowSeconds: number, limit: AttemptLimit): Promise<PasswordAttemptReservation>

  /** Forgets the window of `accountKey`. */
  clear(accountKey: string): Promise<void>

  /** Deletes every window that started at or before `windowStartedAtOrBefore`; returns how many. */
  deleteExpired(windowStartedAtOrBefore: number): Promise<number>
}
