// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { isApiError } from '@/lib/http/api-error'
import { useProfile, useRemoveAvatar, useUpdateAvatar, useUpdateProfile } from './use-settings'

/** Name, last name and photo of the signed-in user. The photo is saved as soon as it is chosen, the names on submit. */
export function useProfileForm() {
  const { t } = useTranslation()
  const { data: profile, isLoading } = useProfile()
  const updateProfile = useUpdateProfile()
  const updateAvatar = useUpdateAvatar()
  const removeAvatar = useRemoveAvatar()
  const [name, setName] = useState('')
  const [surname, setSurname] = useState('')

  useEffect(() => {
    if (profile) {
      setName(profile.name ?? '')
      setSurname(profile.surname ?? '')
    }
  }, [profile])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    try {
      await updateProfile.mutateAsync({ name, surname })
      toast.success(t('settings.profile.saved.success'))
    } catch (err) {
      toast.error((isApiError(err) ? err.data?.detail : undefined) ?? t('settings.profile.saved.error'))
    }
  }

  const changePhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      await updateAvatar.mutateAsync(file)
      toast.success(t('settings.profile.avatar.success'))
    } catch {
      toast.error(t('settings.profile.avatar.error'))
    }
    // Emptied so that choosing the same file again is a change.
    event.target.value = ''
  }

  const removePhoto = async () => {
    try {
      await removeAvatar.mutateAsync()
      toast.success(t('settings.profile.avatarRemoved'))
    } catch {
      toast.error(t('settings.profile.avatarRemove.error'))
    }
  }

  return {
    profile,
    isLoading,
    name,
    setName,
    surname,
    setSurname,
    save,
    isSaving: updateProfile.isPending,
    changePhoto,
    isUploadingPhoto: updateAvatar.isPending,
    removePhoto,
    isRemovingPhoto: removeAvatar.isPending,
  }
}
