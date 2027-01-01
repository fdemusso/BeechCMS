// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { InferRequestType, InferResponseType } from 'hono/client'
import type { rpc } from '@/lib/rpc'

// Read off the routes, not restated: the API is the only place these shapes are defined.
type Settings = typeof rpc.api.settings

export type NotificationPrefs = InferResponseType<Settings['notifications']['$get']>
export type UserProfile = InferResponseType<Settings['me']['$get']>
export type Session = InferResponseType<Settings['sessions']['$get']>[number]
export type ActivityEntry = InferResponseType<Settings['activity']['$get']>[number]
export type StorageStats = InferResponseType<Settings['storage']['$get']>
export type GeneralSettings = InferResponseType<Settings['$get']>
export type UpdateGeneralSettingsPayload = InferRequestType<Settings['$put']>['json']

export type { MfaStatus } from '@beechcms/core'

/** Strong re-authentication: the password, plus the TOTP code when two-factor is active. */
export interface StrongReauthPayload {
  password: string
  code?: string
}

/** Body of `PUT /api/settings/profile`. The credentials are needed only when `email` changes. */
export interface UpdateProfilePayload {
  name?: string
  surname?: string
}

/** A new address waiting for its link to be used. `expiresAt` is in epoch seconds. */
export interface PendingEmailChange {
  newEmail: string
  expiresAt: number
}

export interface RequestEmailChangePayload {
  newEmail: string
  currentPassword?: string
  mfaCode?: string
}

/** The one-time answer of `POST /api/settings/mfa/enrolment`. Lives only in component state, never in a query. */
export interface MfaEnrolment {
  secret: string
  otpauthUri: string
}

export type SettingsTab =
  | 'account' | 'notifications' | 'connected-apps'
  | 'appearance' | 'language'
  | 'site' | 'people' | 'storage'
