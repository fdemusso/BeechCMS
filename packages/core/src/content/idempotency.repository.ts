// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

export interface IdempotencyRecord {
  key: string
  fingerprint: string
  responseStatus: number
  responseBody: string
  expiresAt: number
}

/** `responseStatus` of a record whose request has not finished; its `responseBody` is `{"id":"<entry id>"}`. */
export const IDEMPOTENCY_IN_PROGRESS_STATUS = 0

export interface IdempotencyReservation {
  key: string
  fingerprint: string
  /** Id the entry gets, unless the reservation takes over an unfinished one. */
  entryId: string
  now: number
  expiresAt: number
  /** An unfinished reservation made before this time may be taken over. */
  staleBefore: number
}

export interface IdempotencyRepository {
  lookup(key: string): Promise<IdempotencyRecord | null>
  /**
   * Holds the key for one request, in a single atomic step. Succeeds when the key is free, when its record has
   * expired, or when an unfinished reservation with the same fingerprint was made before `staleBefore`: that one
   * keeps its entry id. Returns the entry id to use, or null when another record holds the key.
   */
  reserve(reservation: IdempotencyReservation): Promise<{ entryId: string } | null>
  /** Removes the reservation made at `reservedAt` for `entryId`, never a completed record or one taken over since. */
  release(key: string, entryId: string, reservedAt: number): Promise<void>
  store(record: IdempotencyRecord): Promise<void>
  cleanup(now: number): Promise<void>
}
