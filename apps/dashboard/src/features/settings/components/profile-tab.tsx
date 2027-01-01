// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Camera, Loader as Loader2, Trash2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { PasswordStrengthIndicator } from '@/components/ui/password-strength-indicator'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { isApiError } from '@/lib/http/api-error'
import { useProfile, useUpdateProfile, useChangePassword, useUpdateAvatar, useRemoveAvatar, useMfaStatus } from '../hooks/use-settings'
import { securityProblem, securityProblemMessageKey } from '../lib/security-problems'
import type { StrongReauthPayload } from '../types/settings.types'
import { ConfirmCredentialsDialog } from './confirm-credentials-dialog'
import { MfaCodeDialog } from './mfa-code-dialog'
import { SettingsActions, SettingsFieldError, SettingsRow, SettingsSection } from '@/components/ui/settings-section'
import { sectionDescriptionDomId } from '@/components/ui/settings-section-ids'

function getInitials(name: string | null, surname: string | null, email: string): string {
  if (name || surname) {
    const parts = []
    if (name) parts.push(name.trim())
    if (surname) parts.push(surname.trim())
    return parts.map(w => w[0]).join('').toUpperCase().slice(0, 2)
  }
  return email.slice(0, 2).toUpperCase()
}

/**
 * Photo, name, last name and email: one row each.
 *
 * The fields name what they hold (`given-name`, `family-name`, `email`) so the browser's autofill offers the right
 * thing in the right place, and the form has no password field, so a password manager leaves it alone.
 *
 * The form is sent without credentials first. The server decides whether the email changes, and only then asks for
 * them, which opens the confirmation popup.
 */
function ProfileSection() {
  const { t } = useTranslation()
  const { data: profile, isLoading } = useProfile()
  const updateProfile = useUpdateProfile()
  const updateAvatar = useUpdateAvatar()
  const removeAvatar = useRemoveAvatar()
  const { data: mfaStatus } = useMfaStatus()
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const [name, setName] = React.useState('')
  const [surname, setSurname] = React.useState('')
  const [email, setEmail] = React.useState('')
  const [confirmOpen, setConfirmOpen] = React.useState(false)

  React.useEffect(() => {
    if (profile) {
      setName(profile.name ?? '')
      setSurname(profile.surname ?? '')
      setEmail(profile.email)
    }
  }, [profile])

  const saveProfile = async (credentials?: StrongReauthPayload) => {
    await updateProfile.mutateAsync({
      name,
      surname,
      email: email || undefined,
      ...(credentials ? { currentPassword: credentials.password, mfaCode: credentials.code } : {}),
    })
    toast.success(t('settings.profile.saved.success'))
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await saveProfile()
    } catch (err) {
      const problem = securityProblem(err)
      if (problem === 'reauth-required') {
        setConfirmOpen(true)
        return
      }
      if (problem) {
        toast.error(t(securityProblemMessageKey(err)))
        return
      }
      const detail = (isApiError(err) ? err.data?.detail : undefined) ?? t('settings.profile.saved.error')
      toast.error(detail)
    }
  }

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      await updateAvatar.mutateAsync(file)
      toast.success(t('settings.profile.avatar.success'))
    } catch {
      toast.error(t('settings.profile.avatar.error'))
    }
    e.target.value = ''
  }

  const handleRemoveAvatar = async () => {
    try {
      await removeAvatar.mutateAsync()
      toast.success(t('settings.profile.avatarRemoved'))
    } catch {
      toast.error(t('settings.profile.avatarRemove.error'))
    }
  }

  const photoBusy = updateAvatar.isPending || removeAvatar.isPending

  return (
    <SettingsSection id="profile" title={t('settings.profile.info.title')} description={t('settings.profile.infoDesc')}>
      {isLoading ? (
        <div role="status" className="flex items-center justify-center py-12">
          <Loader2 aria-hidden className="size-6 animate-spin text-muted-foreground" />
          <span className="sr-only">{t('common.loading')}</span>
        </div>
      ) : (
        <form
          onSubmit={handleSaveProfile}
          aria-describedby={sectionDescriptionDomId('profile')}
          aria-busy={updateProfile.isPending}
        >
          <SettingsRow label={t('settings.profile.photo.label')} controlClassName="sm:w-auto">
            <div className="relative w-fit sm:ml-auto">
              {/* The circle is the button: hovering or focusing it reveals the camera over the photo. */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={photoBusy}
                aria-label={t('settings.profile.changePhoto')}
                className="group relative block rounded-full outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30"
              >
                <Avatar className="size-16">
                  {/* Decorative: the button around it already says what it does. */}
                  <AvatarImage src={profile?.avatarUrl ?? undefined} alt="" />
                  <AvatarFallback className="text-xl">
                    {getInitials(profile?.name ?? null, profile?.surname ?? null, profile?.email ?? '')}
                  </AvatarFallback>
                </Avatar>
                <span
                  aria-hidden
                  className={
                    // design-ok: dark overlay on a user image, not a modal backdrop (avatar hover)
                    'absolute inset-0 flex items-center justify-center rounded-full bg-black/50 text-white transition-opacity ' +
                    (updateAvatar.isPending ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100')
                  }
                >
                  {updateAvatar.isPending ? <Loader2 className="size-5 animate-spin" /> : <Camera className="size-5" />}
                </span>
              </button>
              {profile?.hasCustomAvatar && (
                <button
                  type="button"
                  onClick={handleRemoveAvatar}
                  disabled={photoBusy}
                  aria-label={t('settings.profile.removePhoto')}
                  className="absolute -right-1 -top-1 flex size-6 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-xs outline-hidden transition-colors hover:text-status-danger-foreground focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50"
                >
                  {removeAvatar.isPending ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Trash2 aria-hidden className="size-3.5" />}
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={handleAvatarChange}
              />
            </div>
          </SettingsRow>

          <SettingsRow label={t('settings.profile.name.label')} htmlFor="profile-name">
            <Input
              id="profile-name"
              name="given-name"
              autoComplete="given-name"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={t('settings.profile.name.placeholder')}
            />
          </SettingsRow>

          <SettingsRow label={t('settings.profile.surname.label')} htmlFor="profile-surname">
            <Input
              id="profile-surname"
              name="family-name"
              autoComplete="family-name"
              value={surname}
              onChange={e => setSurname(e.target.value)}
              placeholder={t('settings.profile.surname.placeholder')}
            />
          </SettingsRow>

          <SettingsRow label={t('settings.profile.email.label')} htmlFor="profile-email">
            <Input
              id="profile-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder={t('settings.profile.email.placeholder')}
            />
          </SettingsRow>

          <SettingsActions>
            <Button type="submit" disabled={updateProfile.isPending}>
              {updateProfile.isPending && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
              {t('settings.profile.saveChanges')}
            </Button>
          </SettingsActions>
        </form>
      )}
      <ConfirmCredentialsDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('settings.security.twoFactor.reauth.title')}
        description={t('settings.profile.emailConfirmDesc')}
        submitLabel={t('settings.profile.saveChanges')}
        codeExpected={mfaStatus === 'active'}
        onSubmit={saveProfile}
      />
    </SettingsSection>
  )
}

/**
 * Current password, new password and its confirmation: one row each.
 *
 * A change-password form carries the account's email in a hidden `username` field, which is how a password manager
 * knows which saved login the new password replaces. The three password fields say which is which
 * (`current-password`, `new-password`) so it offers to fill the first and to generate the second.
 *
 * The form is sent without a code first. The server checks the password before it asks for a code, so a wrong
 * password fails here and only a correct one opens the two-factor popup.
 */
function PasswordSection() {
  const { t } = useTranslation()
  const changePassword = useChangePassword()
  // The strength bar also weighs the password against who the user is (a name or email in it scores lower).
  const { data: profile } = useProfile()
  const [currentPassword, setCurrentPassword] = React.useState('')
  const [formError, setFormError] = React.useState<string | null>(null)
  const [newPassword, setNewPassword] = React.useState('')
  const [confirmPassword, setConfirmPassword] = React.useState('')
  const [confirmMismatch, setConfirmMismatch] = React.useState(false)
  const [codeOpen, setCodeOpen] = React.useState(false)
  const confirmRef = React.useRef<HTMLInputElement>(null)

  const submitChange = async (mfaCode?: string) => {
    await changePassword.mutateAsync({ currentPassword, newPassword, ...(mfaCode ? { mfaCode } : {}) })
    toast.success(t('settings.profile.password.success'))
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (newPassword !== confirmPassword) {
      // Said next to the field, and the focus goes there, instead of in a toast that is gone before it is read.
      setConfirmMismatch(true)
      confirmRef.current?.focus()
      return
    }
    if (newPassword === currentPassword) {
      setFormError(t('settings.profile.passwordSame'))
      return
    }
    setFormError(null)
    try {
      await submitChange()
    } catch (err) {
      const problem = securityProblem(err)
      if (problem === 'mfa-code-required') {
        setCodeOpen(true)
        return
      }
      if (!problem) {
        // Problem bodies carry `detail`; the settings validation refusals carry `error`.
        const detail = (isApiError(err) ? (err.data?.detail ?? err.data?.error) : undefined) ?? t('settings.profile.password.error')
        toast.error(detail)
        return
      }
      setFormError(t(securityProblemMessageKey(err)))
    }
  }

  return (
    <SettingsSection id="password" title={t('settings.profile.password.title')} description={t('settings.profile.passwordDesc')}>
      <form
        onSubmit={handleChangePassword}
        aria-describedby={sectionDescriptionDomId('password')}
        aria-busy={changePassword.isPending}
      >
        <input type="email" name="username" autoComplete="username" value={profile?.email ?? ''} readOnly hidden />

        <SettingsRow label={t('settings.profile.currentPassword')} htmlFor="current-password">
          <PasswordInput
            id="current-password"
            name="current-password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={e => { setCurrentPassword(e.target.value); setFormError(null) }}
          />
        </SettingsRow>

        <SettingsRow label={t('settings.profile.newPassword')} htmlFor="new-password">
          <PasswordInput
            id="new-password"
            name="new-password"
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={e => { setNewPassword(e.target.value); setConfirmMismatch(false); setFormError(null) }}
            aria-describedby={newPassword ? 'new-password-strength' : undefined}
          />
          {newPassword && (
            <PasswordStrengthIndicator
              id="new-password-strength"
              className="mt-2"
              password={newPassword}
              name={profile?.name ?? undefined}
              surname={profile?.surname ?? undefined}
              email={profile?.email}
              translationPrefix="setup"
            />
          )}
        </SettingsRow>

        <SettingsRow label={t('settings.profile.confirmPassword')} htmlFor="confirm-password">
          <PasswordInput
            ref={confirmRef}
            id="confirm-password"
            name="confirm-password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={e => { setConfirmPassword(e.target.value); setConfirmMismatch(false) }}
            aria-invalid={confirmMismatch || undefined}
            aria-describedby={confirmMismatch ? 'confirm-password-error' : undefined}
          />
          {confirmMismatch && (
            <SettingsFieldError id="confirm-password-error">{t('settings.profile.passwordMismatch')}</SettingsFieldError>
          )}
        </SettingsRow>

        {formError && <SettingsFieldError id="password-form-error">{formError}</SettingsFieldError>}

        <SettingsActions>
          <Button type="submit" variant="outline" disabled={changePassword.isPending}>
            {changePassword.isPending && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
            {t('settings.profile.updatePassword')}
          </Button>
        </SettingsActions>
      </form>
      <MfaCodeDialog
        open={codeOpen}
        onOpenChange={setCodeOpen}
        title={t('settings.profile.mfaDialogTitle')}
        description={t('settings.profile.mfaDialogDesc')}
        submitLabel={t('settings.profile.updatePassword')}
        onSubmit={submitChange}
      />
    </SettingsSection>
  )
}

/** Profile and password, in page order. */
export function ProfileTab() {
  return (
    <>
      <ProfileSection />
      <PasswordSection />
    </>
  )
}
