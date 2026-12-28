// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { IDEMPOTENCY_IN_PROGRESS_STATUS } from '@beechcms/core'
import type { IClock, IdempotencyRepository, IdempotencyRecord, IdempotencyReservation } from '@beechcms/core'
import { BaseD1Repository } from './base.repository.d1.js'

type IdempotencyRow = {
  idempotency_key: string
  request_fingerprint: string
  response_status: number
  response_body: string
  expires_at: number
}

export class D1IdempotencyRepository extends BaseD1Repository implements IdempotencyRepository {
  constructor(database: D1Database, private readonly clock: IClock) {
    super(database)
  }

  /**
   * Looks up an idempotency record by its key.
   */
  async lookup(idempotencyKey: string): Promise<IdempotencyRecord | null> {
    const idempotencyRecordResult = await this.database.prepare(
      `SELECT idempotency_key, request_fingerprint, response_status, response_body, expires_at
       FROM public_idempotency_keys WHERE idempotency_key = ? LIMIT 1`
    ).bind(idempotencyKey).first<IdempotencyRow>()

    if (!idempotencyRecordResult) {
      return null
    }

    return {
      key: idempotencyRecordResult.idempotency_key,
      fingerprint: idempotencyRecordResult.request_fingerprint,
      responseStatus: idempotencyRecordResult.response_status,
      responseBody: idempotencyRecordResult.response_body,
      expiresAt: idempotencyRecordResult.expires_at
    }
  }

  /**
   * Inserts the reservation, or takes over an expired record or an abandoned reservation. One statement, so two
   * requests can never both hold a key.
   */
  async reserve(reservation: IdempotencyReservation): Promise<{ entryId: string } | null> {
    // In the SET and WHERE clauses a bare column is the stored row, `excluded` the new one.
    const held = await this.database.prepare(
      `INSERT INTO public_idempotency_keys (idempotency_key, request_fingerprint, response_status, response_body, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(idempotency_key) DO UPDATE SET
         request_fingerprint = excluded.request_fingerprint,
         response_status = excluded.response_status,
         response_body = CASE WHEN expires_at < excluded.created_at THEN excluded.response_body ELSE response_body END,
         created_at = excluded.created_at,
         expires_at = excluded.expires_at
       WHERE expires_at < excluded.created_at
          OR (response_status = excluded.response_status AND request_fingerprint = excluded.request_fingerprint AND created_at < ?)
       RETURNING response_body`
    ).bind(
      reservation.key,
      reservation.fingerprint,
      IDEMPOTENCY_IN_PROGRESS_STATUS,
      JSON.stringify({ id: reservation.entryId }),
      reservation.now,
      reservation.expiresAt,
      reservation.staleBefore
    ).first<{ response_body: string }>()

    if (!held) return null
    return { entryId: (JSON.parse(held.response_body) as { id: string }).id }
  }

  /**
   * Removes an unfinished reservation that the caller still owns.
   */
  async release(idempotencyKey: string, entryId: string, reservedAt: number): Promise<void> {
    await this.database.prepare(
      `DELETE FROM public_idempotency_keys
       WHERE idempotency_key = ? AND response_status = ? AND created_at = ? AND response_body = ?`
    ).bind(idempotencyKey, IDEMPOTENCY_IN_PROGRESS_STATUS, reservedAt, JSON.stringify({ id: entryId })).run()
  }

  /**
   * Stores or updates an idempotency record.
   */
  async store(idempotencyData: IdempotencyRecord): Promise<void> {
    await this.database.prepare(
      `INSERT INTO public_idempotency_keys (idempotency_key, request_fingerprint, response_status, response_body, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(idempotency_key) DO UPDATE SET
         request_fingerprint = excluded.request_fingerprint,
         response_status = excluded.response_status,
         response_body = excluded.response_body,
         created_at = excluded.created_at,
         expires_at = excluded.expires_at`
    ).bind(
      idempotencyData.key, 
      idempotencyData.fingerprint, 
      idempotencyData.responseStatus, 
      idempotencyData.responseBody, 
      this.clock.nowSeconds(), 
      idempotencyData.expiresAt
    ).run()
  }

  /**
   * Cleans up expired idempotency records.
   */
  async cleanup(expirationTimestamp: number): Promise<void> {
    await this.database.prepare(`DELETE FROM public_idempotency_keys WHERE expires_at < ?`).bind(expirationTimestamp).run()
  }
}
