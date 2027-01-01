// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/** A new account address waiting for its confirmation link to be used. */
export interface PendingEmailChange {
  newEmail: string
  /** Epoch seconds after which the link no longer works. */
  expiresAt: number
}

export interface NewEmailChangeRequest extends PendingEmailChange {
  userId: string
  /** Only the hash is stored: the plaintext exists once, in the email to the new address. */
  tokenHash: string
}

export interface ConfirmEmailChangeInput {
  userId: string
  tokenHash: string
  /** The session that stays signed in. */
  keepSessionTokenHash: string
  nowTimestamp: number
}

/** At most one request per user: a new one replaces the one before, whose link stops working. */
export interface IEmailChangeRepository {
  replacePending(request: NewEmailChangeRequest): Promise<void>

  /** The user's unexpired request, or null. */
  findPending(userId: string, nowTimestamp: number): Promise<PendingEmailChange | null>

  /** Drops the user's request. Returns false when there was none. */
  cancel(userId: string): Promise<boolean>

  /**
   * Redeems the request of `userId` in one atomic unit: stores the new address, signs out every session except
   * `keepSessionTokenHash`, voids the password reset links mailed to the old address and removes the request.
   * Returns the new address, or null (writing nothing) when the token is unknown, expired, already used or
   * another user's, or when the address went to another account in the meantime.
   */
  confirm(input: ConfirmEmailChangeInput): Promise<string | null>
}
