// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { settingsApi } from '../api/settings.api'
import type { NotificationPrefs } from '../types/settings.types'
import { GENERAL_SETTINGS_QUERY_KEY, ME_QUERY_KEY, useMe } from "@/features/shared"

const SETTINGS_QUERY_KEYS = {
  all: ['settings'] as const,
  /** Same key as `features/shared`'s `useMe()` — one cache entry for `/settings/me`. */
  profile: () => ME_QUERY_KEY,
  sessions: () => [...SETTINGS_QUERY_KEYS.all, 'sessions'] as const,
  activity: () => [...SETTINGS_QUERY_KEYS.all, 'activity'] as const,
  storage: () => [...SETTINGS_QUERY_KEYS.all, 'storage'] as const,
  notifications: () => [...SETTINGS_QUERY_KEYS.all, 'notifications'] as const,
  general: () => GENERAL_SETTINGS_QUERY_KEY,
  mfa: () => [...SETTINGS_QUERY_KEYS.all, 'mfa'] as const,
  emailChange: () => [...SETTINGS_QUERY_KEYS.all, 'email-change'] as const,
}

export function useGeneralSettings() {
  return useQuery({
    queryKey: SETTINGS_QUERY_KEYS.general(),
    queryFn: settingsApi.getGeneralSettings,
    staleTime: 24 * 60 * 60 * 1000, // Very stable
  })
}

export function useUpdateGeneralSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: settingsApi.updateGeneralSettings,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.general() })
    },
  })
}

/** @deprecated for new code — prefer `useMe()` from `@/features/shared`.
 *  Kept as the profile-shaped view onto the same query. */
export function useProfile() {
  return useMe()
}

export function useUpdateProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: settingsApi.updateProfile,
    onSuccess: () => qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.profile() }),
  })
}

export function useChangePassword() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: settingsApi.changePassword,
    // Changing the password signs the other sessions out, cancels a pending email change and writes an event.
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.emailChange() }),
      qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sessions() }),
      qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.activity() }),
    ]),
  })
}

/** The new address waiting for confirmation, or null. Never from a stale cache: its link may have been used elsewhere. */
export function usePendingEmailChange() {
  return useQuery({
    queryKey: SETTINGS_QUERY_KEYS.emailChange(),
    queryFn: settingsApi.getPendingEmailChange,
    staleTime: 0,
  })
}

/** A request and its cancellation both change what is pending and write an event. */
function useInvalidateAfterEmailChange() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.emailChange() }),
      qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.activity() }),
    ])
}

export function useRequestEmailChange() {
  const invalidate = useInvalidateAfterEmailChange()
  return useMutation({ mutationFn: settingsApi.requestEmailChange, onSuccess: invalidate })
}

export function useCancelEmailChange() {
  const invalidate = useInvalidateAfterEmailChange()
  return useMutation({ mutationFn: settingsApi.cancelEmailChange, onSuccess: invalidate })
}

/** The profile, the sessions, the activity and the pending request all change. */
export function useConfirmEmailChange() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: settingsApi.confirmEmailChange,
    onSuccess: () => qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.all }),
  })
}

export function useUpdateAvatar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (file: File) => {
      const url = await settingsApi.uploadAvatar(file)
      await settingsApi.updateAvatar(url)
      return url
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.profile() }),
  })
}

/** Clears the user's own photo: the profile then falls back to Gravatar, or to the initials when there is none. */
export function useRemoveAvatar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => settingsApi.updateAvatar(null),
    onSuccess: () => qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.profile() }),
  })
}

export function useSessions() {
  return useQuery({
    queryKey: SETTINGS_QUERY_KEYS.sessions(),
    queryFn: settingsApi.getSessions,
    staleTime: 60 * 1000,
  })
}

export function useRevokeSession() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: settingsApi.revokeSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sessions() }),
  })
}

export function useSettingsActivity() {
  return useQuery({
    queryKey: SETTINGS_QUERY_KEYS.activity(),
    queryFn: settingsApi.getActivity,
    staleTime: 60 * 1000,
  })
}

export function useStorageStats() {
  return useQuery({
    queryKey: SETTINGS_QUERY_KEYS.storage(),
    queryFn: settingsApi.getStorage,
    staleTime: 5 * 60 * 1000,
  })
}

export function useNotificationPrefs(options?: { readonly enabled?: boolean }) {
  return useQuery({
    queryKey: SETTINGS_QUERY_KEYS.notifications(),
    queryFn: settingsApi.getNotifications,
    staleTime: 5 * 60 * 1000,
    enabled: options?.enabled ?? true,
  })
}

export function useUpdateNotificationPrefs() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (prefs: NotificationPrefs) => settingsApi.updateNotifications(prefs),
    onSuccess: () => qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.notifications() }),
  })
}

export function useMfaStatus() {
  return useQuery({
    queryKey: SETTINGS_QUERY_KEYS.mfa(),
    queryFn: settingsApi.getMfaStatus,
    staleTime: 60 * 1000,
  })
}

/** `gcTime: 0` keeps the one-time secret out of the mutation cache once the dialog unmounts. */
export function useStartMfaEnrolment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: settingsApi.startMfaEnrolment,
    gcTime: 0,
    onSettled: () => qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.mfa() }),
  })
}

/** Other sessions were revoked and an event was written, so sessions and activity are stale too. */
function useInvalidateAfterMfaChange() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.mfa() }),
      qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.sessions() }),
      qc.invalidateQueries({ queryKey: SETTINGS_QUERY_KEYS.activity() }),
    ])
}

export function useConfirmMfaEnrolment() {
  const invalidate = useInvalidateAfterMfaChange()
  return useMutation({ mutationFn: settingsApi.confirmMfaEnrolment, onSuccess: invalidate })
}

export function useDisableMfa() {
  const invalidate = useInvalidateAfterMfaChange()
  return useMutation({ mutationFn: settingsApi.disableMfa, onSuccess: invalidate })
}

export function useReauth() {
  return useMutation({ mutationFn: settingsApi.reauth })
}
