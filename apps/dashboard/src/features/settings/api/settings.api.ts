// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { AccountLanguage } from '@beechcms/core'
import { rpc } from '@/lib/rpc'
import { uploadFile } from '@/lib/upload'
import type {
  NotificationPrefs,
  UserProfile,
  Session,
  ActivityEntry,
  StorageStats,
  GeneralSettings,
  UpdateGeneralSettingsPayload,
  MfaStatus,
  MfaEnrolment,
  StrongReauthPayload,
  UpdateProfilePayload,
  PendingEmailChange,
  RequestEmailChangePayload,
} from '../types/settings.types'

export const settingsApi = {
  getProfile: async (): Promise<UserProfile> => {
    const response = await rpc.api.settings.me.$get()
    return response.json()
  },

  updateProfile: async (payload: UpdateProfilePayload): Promise<void> => {
    await rpc.api.settings.profile.$put({ json: payload })
  },

  getPendingEmailChange: async (): Promise<PendingEmailChange | null> => {
    const response = await rpc.api.settings['email-change'].$get()
    return (await response.json()).pending
  },

  requestEmailChange: async (payload: RequestEmailChangePayload): Promise<void> => {
    await rpc.api.settings['email-change'].$post({ json: payload })
  },

  cancelEmailChange: async (): Promise<void> => {
    await rpc.api.settings['email-change'].$delete()
  },

  /** Returns the address the account has now. */
  confirmEmailChange: async (token: string): Promise<string> => {
    const response = await rpc.api.settings['email-change'].confirm.$post({ json: { token } })
    return (await response.json()).email
  },

  changePassword: async (payload: { currentPassword: string; newPassword: string; mfaCode?: string }): Promise<void> => {
    await rpc.api.settings.password.$put({ json: payload })
  },

  updateAvatar: async (avatarUrl: string | null): Promise<void> => {
    await rpc.api.settings.avatar.$put({ json: { avatarUrl } })
  },

  updateLanguage: async (language: AccountLanguage): Promise<void> => {
    await rpc.api.settings.language.$put({ json: { language } })
  },

  uploadAvatar: async (file: File): Promise<string> => {
    return uploadFile(file)
  },

  getSessions: async (): Promise<Session[]> => {
    const response = await rpc.api.settings.sessions.$get()
    return response.json()
  },

  revokeSession: async (id: string): Promise<void> => {
    await rpc.api.settings.sessions[':id'].$delete({ param: { id } })
  },

  getActivity: async (): Promise<ActivityEntry[]> => {
    const response = await rpc.api.settings.activity.$get()
    return response.json()
  },

  getStorage: async (): Promise<StorageStats> => {
    const response = await rpc.api.settings.storage.$get()
    return response.json()
  },

  getNotifications: async (): Promise<NotificationPrefs> => {
    const response = await rpc.api.settings.notifications.$get()
    return response.json()
  },

  updateNotifications: async (prefs: NotificationPrefs): Promise<void> => {
    await rpc.api.settings.notifications.$put({ json: prefs })
  },

  getGeneralSettings: async (): Promise<GeneralSettings> => {
    const response = await rpc.api.settings.$get()
    return response.json()
  },

  updateGeneralSettings: async (payload: UpdateGeneralSettingsPayload): Promise<void> => {
    await rpc.api.settings.$put({ json: payload })
  },

  getMfaStatus: async (): Promise<MfaStatus> => {
    const response = await rpc.api.settings.mfa.$get()
    return (await response.json()).status
  },

  startMfaEnrolment: async (): Promise<MfaEnrolment> => {
    const response = await rpc.api.settings.mfa.enrolment.$post()
    return response.json()
  },

  confirmMfaEnrolment: async (code: string): Promise<void> => {
    await rpc.api.settings.mfa.enrolment.confirm.$post({ json: { code } })
  },

  disableMfa: async (payload: StrongReauthPayload): Promise<void> => {
    await rpc.api.settings.mfa.disable.$post({ json: payload })
  },

  reauth: async (payload: StrongReauthPayload): Promise<void> => {
    await rpc.api.settings.reauth.$post({ json: payload })
  },
}
