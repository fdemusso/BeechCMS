// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import type { AdminGuardedResult, PageRequest } from '../rbac/types.js'
import type { AccountLanguage } from './account-language.js'

export interface UserRecord {
  id: string
  email: string
  name: string | null
  surname: string | null
  passwordHash: string
  avatarUrl: string | null
  notificationPreferences: string
  /** Dashboard language the user works in, used for their emails. Null until it was recorded once. */
  language: AccountLanguage | null
  /**
   * Reversible deactivation (`users.is_active`). A deactivated account keeps its rows,
   * its assignments and its refresh tokens, but is refused at every authorization
   * boundary — which is what makes revocation instant despite 15-minute access JWTs.
   */
  isActive: boolean
}

/**
 * Administrative projection of an account. Deliberately carries NO `passwordHash`:
 * account listings must never put credential material on the wire.
 */
export interface AccountSummary {
  id: string
  email: string
  name: string | null
  surname: string | null
  isActive: boolean
  createdAt: number
}

export interface NewUserInput {
  id: string
  email: string
  passwordHash: string
  name: string | null
  surname: string | null
}

/**
 * The (role, scope) grant `createInitialAdmin` writes in the same transaction as the
 * account itself, so the first administrator can never exist without one.
 */
export interface InitialRoleGrant {
  id: string
  roleId: string
  scope: string
}

export interface IUserRepository {
  /**
   * Returns the total number of registered users.
   * Used to block re-setup when at least one administrator account already exists.
   */
  countAll(): Promise<number>

  /** Retrieves a user by their unique identifier, or null if not found. */
  findById(userId: string): Promise<UserRecord | null>

  /** Retrieves a user by their email address, or null if not found. */
  findByEmail(email: string): Promise<UserRecord | null>

  /** Inserts a new user record. */
  create(user: NewUserInput): Promise<void>

  /**
   * Atomically creates the first administrator account AND its `roleGrant`,
   * guarded by a setup-completed marker row inserted in the same transaction.
   * The account can never exist without its role: callers must resolve the
   * grant before calling this, so a missing or unresolvable role aborts setup
   * with nothing written instead of leaving a stranded, unrecoverable admin.
   * Returns false instead of throwing when setup was already completed
   * concurrently.
   */
  createInitialAdmin(user: NewUserInput, roleGrant: InitialRoleGrant): Promise<boolean>

  /** Updates the user's name and/or surname. The email changes only through `IEmailChangeRepository`. */
  updateProfile(userId: string, fields: { name?: string; surname?: string }): Promise<void>

  /** Replaces the user's stored password hash after a successful password change. */
  updatePasswordHash(userId: string, newPasswordHash: string): Promise<void>

  /**
   * Stores the new hash and revokes every refresh token of the user except the one whose hash is
   * `keepSessionTokenHash` (null revokes all), in one atomic batch. A pending email change is dropped with them.
   */
  changePasswordAndRevokeSessions(userId: string, newPasswordHash: string, nowTimestamp: number, keepSessionTokenHash: string | null): Promise<void>

  /** Sets or clears the user's avatar URL. */
  updateAvatarUrl(userId: string, avatarUrl: string | null): Promise<void>

  /** Records the user's Dashboard language. */
  updateLanguage(userId: string, language: AccountLanguage): Promise<void>

  /** Persists the user's notification preferences as a JSON string. */
  updateNotificationPreferences(userId: string, preferencesJson: string): Promise<void>

  /**
   * The user's stored UI preferences container (`users.ui_prefs`) as a raw JSON string, or null when the
   * user does not exist. Parsing and defaults belong to `parseStoredUiPreferences`.
   */
  findUiPreferences(userId: string): Promise<string | null>

  /**
   * Replaces the user's UI preferences container with `preferencesJson`, already validated against
   * `uiPreferencesSchema`. Returns false when no user row matched, so nothing was written.
   */
  updateUiPreferences(userId: string, preferencesJson: string): Promise<boolean>

  /**
   * Checks whether the given email is already registered to a different user.
   * Used during an email change to detect conflicts without exposing whether
   * an unrelated account exists.
   */
  emailBelongsToAnotherUser(email: string, currentUserId: string): Promise<boolean>

  /** One page of accounts, oldest first, without credential material. */
  listAccounts(page: PageRequest): Promise<AccountSummary[]>

  /** One account by id, without credential material. Null when absent. */
  findAccountById(userId: string): Promise<AccountSummary | null>

  /**
   * Flips `users.is_active`. `not-found` when the user does not exist.
   * Reversible by design (brief §4): rows, assignments and tokens are all preserved.
   * Deactivation returns `last-global-admin` and changes nothing when the account is the
   * last active global administrator.
   */
  setActive(userId: string, isActive: boolean): Promise<AdminGuardedResult>
}
