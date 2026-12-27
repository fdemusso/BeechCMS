// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { IdempotencyRepository, IdempotencyRecord } from '@beechcms/core'

export class StaticIdempotencyRepository implements IdempotencyRepository {
  private records = new Map<string, IdempotencyRecord>()

  async lookup(key: string): Promise<IdempotencyRecord | null> {
    // Like the D1 repository: expiry is the handler's decision, on the app's clock.
    return this.records.get(key) ?? null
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
