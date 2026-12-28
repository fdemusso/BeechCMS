// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { IDEMPOTENCY_IN_PROGRESS_STATUS } from '@beechcms/core'
import type { IdempotencyRepository, IdempotencyRecord, IdempotencyReservation } from '@beechcms/core'

export class StaticIdempotencyRepository implements IdempotencyRepository {
  private records = new Map<string, IdempotencyRecord>()

  async lookup(key: string): Promise<IdempotencyRecord | null> {
    // Like the D1 repository: expiry is the handler's decision, on the app's clock.
    return this.records.get(key) ?? null
  }

  private reservedAt = new Map<string, number>()

  async reserve(reservation: IdempotencyReservation): Promise<{ entryId: string } | null> {
    const held = this.records.get(reservation.key)
    const expired = held !== undefined && held.expiresAt < reservation.now
    const abandoned = held !== undefined
      && held.responseStatus === IDEMPOTENCY_IN_PROGRESS_STATUS
      && held.fingerprint === reservation.fingerprint
      && (this.reservedAt.get(reservation.key) ?? 0) < reservation.staleBefore
    if (held && !expired && !abandoned) return null

    const entryId = held && !expired ? (JSON.parse(held.responseBody) as { id: string }).id : reservation.entryId
    this.records.set(reservation.key, {
      key: reservation.key,
      fingerprint: reservation.fingerprint,
      responseStatus: IDEMPOTENCY_IN_PROGRESS_STATUS,
      responseBody: JSON.stringify({ id: entryId }),
      expiresAt: reservation.expiresAt,
    })
    this.reservedAt.set(reservation.key, reservation.now)
    return { entryId }
  }

  async release(key: string, entryId: string, reservedAt: number): Promise<void> {
    const held = this.records.get(key)
    if (held?.responseStatus !== IDEMPOTENCY_IN_PROGRESS_STATUS) return
    if (this.reservedAt.get(key) !== reservedAt || held.responseBody !== JSON.stringify({ id: entryId })) return
    this.records.delete(key)
  }

  async store(record: IdempotencyRecord): Promise<void> {
    this.records.set(record.key, record)
  }

  async cleanup(now: number): Promise<void> {
    for (const [key, record] of this.records) {
      if (record.expiresAt < now) this.records.delete(key)
    }
  }
}
