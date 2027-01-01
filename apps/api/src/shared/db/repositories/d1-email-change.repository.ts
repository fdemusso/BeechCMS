// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import type { ConfirmEmailChangeInput, IEmailChangeRepository, NewEmailChangeRequest, PendingEmailChange } from '@beechcms/core'

/**
 * The request a link can redeem. Binds: user id, token hash, now. An address that went to another account after the
 * request is refused whatever its letter case, which the UNIQUE constraint does not catch.
 */
const REDEEMABLE = `FROM email_change_requests WHERE user_id = ? AND token_hash = ? AND expires_at > ?
  AND NOT EXISTS (SELECT 1 FROM users WHERE LOWER(users.email) = LOWER(email_change_requests.new_email) AND users.id <> email_change_requests.user_id)`

export class D1EmailChangeRepository implements IEmailChangeRepository {
  constructor(private readonly db: D1Database) {}

  async replacePending(request: NewEmailChangeRequest): Promise<void> {
    await this.db
      .prepare('INSERT OR REPLACE INTO email_change_requests (user_id, new_email, token_hash, expires_at) VALUES (?, ?, ?, ?)')
      .bind(request.userId, request.newEmail, request.tokenHash, request.expiresAt)
      .run()
  }

  async findPending(userId: string, nowTimestamp: number): Promise<PendingEmailChange | null> {
    const row = await this.db
      .prepare('SELECT new_email, expires_at FROM email_change_requests WHERE user_id = ? AND expires_at > ?')
      .bind(userId, nowTimestamp)
      .first<{ new_email: string; expires_at: number }>()
    return row ? { newEmail: row.new_email, expiresAt: row.expires_at } : null
  }

  async cancel(userId: string): Promise<boolean> {
    const result = await this.db.prepare('DELETE FROM email_change_requests WHERE user_id = ?').bind(userId).run()
    return (result.meta.changes ?? 0) > 0
  }

  async confirm({ userId, tokenHash, keepSessionTokenHash, nowTimestamp }: ConfirmEmailChangeInput): Promise<string | null> {
    const request = [userId, tokenHash, nowTimestamp] as const
    // db.batch is one transaction. The request is removed last, so the guarded writes before it still see it; a
    // concurrent confirm then finds none and writes nothing.
    const [, , , removed] = await this.db.batch<{ new_email: string }>([
      this.db
        .prepare(`UPDATE users SET email = (SELECT new_email ${REDEEMABLE}) WHERE id = ? AND EXISTS (SELECT 1 ${REDEEMABLE})`)
        .bind(...request, userId, ...request),
      this.db
        .prepare(`UPDATE refresh_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND token_hash <> ? AND EXISTS (SELECT 1 ${REDEEMABLE})`)
        .bind(nowTimestamp, userId, keepSessionTokenHash, ...request),
      this.db
        .prepare(`UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL AND EXISTS (SELECT 1 ${REDEEMABLE})`)
        .bind(nowTimestamp, userId, ...request),
      this.db.prepare(`DELETE ${REDEEMABLE} RETURNING new_email`).bind(...request),
    ])
    return removed.results[0]?.new_email ?? null
  }
}
