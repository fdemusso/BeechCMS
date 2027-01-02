// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, Loader as Loader2, Trash2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { PasswordStrengthIndicator } from '@/components/ui/password-strength-indicator'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { usePasswordChange } from '../hooks/use-password-change'
import { useProfileForm } from '../hooks/use-profile-form'
import { useProfile } from '../hooks/use-settings'
import { profileInitials } from '../lib/profile-initials'
import { EmailSection } from './email-section'
import { MfaCodeDialog } from './mfa-code-dialog'
import { SettingsActions, SettingsFieldError, SettingsRow, SettingsSection } from '@/components/ui/settings-section'
import { sectionDescriptionDomId } from '@/components/ui/settings-section-ids'

/**
 * Photo, name and last name: one row each.
 *
 * The fields name what they hold (`given-name`, `family-name`) so the browser's autofill offers the right
 * thing in the right place, and the form has no password field, so a password manager leaves it alone.
 */
function ProfileSection() {
  const { t } = useTranslation()
  const form = useProfileForm()
  const { profile } = form
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const photoBusy = form.isUploadingPhoto || form.isRemovingPhoto

  return (
    <SettingsSection id="profile" title={t('settings.profile.info.title')} description={t('settings.profile.infoDesc')}>
      {form.isLoading ? (
        <div role="status" className="flex items-center justify-center py-12">
          <Loader2 aria-hidden className="size-6 animate-spin text-muted-foreground" />
          <span className="sr-only">{t('common.loading')}</span>
        </div>
      ) : (
        <form
          onSubmit={form.save}
          aria-describedby={sectionDescriptionDomId('profile')}
          aria-busy={form.isSaving}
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
                    {profileInitials(profile?.name ?? null, profile?.surname ?? null, profile?.email ?? '')}
                  </AvatarFallback>
                </Avatar>
                <span
                  aria-hidden
                  className={
                    // design-ok: dark overlay on a user image, not a modal backdrop (avatar hover)
                    'absolute inset-0 flex items-center justify-center rounded-full bg-black/50 text-white transition-opacity ' +
                    (form.isUploadingPhoto ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100')
                  }
                >
                  {form.isUploadingPhoto ? <Loader2 className="size-5 animate-spin" /> : <Camera className="size-5" />}
                </span>
              </button>
              {profile?.hasCustomAvatar && (
                <button
                  type="button"
                  onClick={form.removePhoto}
                  disabled={photoBusy}
                  aria-label={t('settings.profile.removePhoto')}
                  className="absolute -right-1 -top-1 flex size-6 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-xs outline-hidden transition-colors hover:text-status-danger-foreground focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50"
                >
                  {form.isRemovingPhoto ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Trash2 aria-hidden className="size-3.5" />}
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={form.changePhoto}
              />
            </div>
          </SettingsRow>

          <SettingsRow label={t('settings.profile.name.label')} htmlFor="profile-name">
            <Input
              id="profile-name"
              name="given-name"
              autoComplete="given-name"
              value={form.name}
              onChange={e => form.setName(e.target.value)}
              placeholder={t('settings.profile.name.placeholder')}
            />
          </SettingsRow>

          <SettingsRow label={t('settings.profile.surname.label')} htmlFor="profile-surname">
            <Input
              id="profile-surname"
              name="family-name"
              autoComplete="family-name"
              value={form.surname}
              onChange={e => form.setSurname(e.target.value)}
              placeholder={t('settings.profile.surname.placeholder')}
            />
          </SettingsRow>

          <SettingsActions>
            <Button type="submit" disabled={form.isSaving}>
              {form.isSaving && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
              {t('settings.profile.saveChanges')}
            </Button>
          </SettingsActions>
        </form>
      )}
    </SettingsSection>
  )
}

/**
 * Current password, new password and its confirmation: one row each.
 *
 * A change-password form carries the account's email in a hidden `username` field, which is how a password manager
 * knows which saved login the new password replaces. The three password fields say which is which
 * (`current-password`, `new-password`) so it offers to fill the first and to generate the second.
 */
function PasswordSection() {
  const { t } = useTranslation()
  // The strength bar also weighs the password against who the user is (a name or email in it scores lower).
  const { data: profile } = useProfile()
  const confirmRef = React.useRef<HTMLInputElement>(null)
  const change = usePasswordChange(() => confirmRef.current?.focus())

  return (
    <SettingsSection id="password" title={t('settings.profile.password.title')} description={t('settings.profile.passwordDesc')}>
      <form
        onSubmit={change.submit}
        aria-describedby={sectionDescriptionDomId('password')}
        aria-busy={change.isSending}
      >
        <input type="email" name="username" autoComplete="username" value={profile?.email ?? ''} readOnly hidden />

        <SettingsRow label={t('settings.profile.currentPassword')} htmlFor="current-password">
          <PasswordInput
            id="current-password"
            name="current-password"
            autoComplete="current-password"
            required
            value={change.currentPassword}
            onChange={e => change.changeCurrentPassword(e.target.value)}
          />
        </SettingsRow>

        <SettingsRow label={t('settings.profile.newPassword')} htmlFor="new-password">
          <PasswordInput
            id="new-password"
            name="new-password"
            autoComplete="new-password"
            required
            value={change.newPassword}
            onChange={e => change.changeNewPassword(e.target.value)}
            aria-describedby={change.newPassword ? 'new-password-strength' : undefined}
          />
          {change.newPassword && (
            <PasswordStrengthIndicator
              id="new-password-strength"
              className="mt-2"
              password={change.newPassword}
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
            value={change.confirmPassword}
            onChange={e => change.changeConfirmPassword(e.target.value)}
            aria-invalid={change.confirmMismatch || undefined}
            aria-describedby={change.confirmMismatch ? 'confirm-password-error' : undefined}
          />
          {change.confirmMismatch && (
            <SettingsFieldError id="confirm-password-error">{t('settings.profile.passwordMismatch')}</SettingsFieldError>
          )}
        </SettingsRow>

        {change.formError && <SettingsFieldError id="password-form-error">{change.formError}</SettingsFieldError>}

        <SettingsActions>
          <Button type="submit" variant="outline" disabled={change.isSending}>
            {change.isSending && <Loader2 aria-hidden className="mr-2 size-4 animate-spin" />}
            {t('settings.profile.updatePassword')}
          </Button>
        </SettingsActions>
      </form>
      <MfaCodeDialog
        open={change.codeOpen}
        onOpenChange={change.setCodeOpen}
        title={t('settings.profile.mfaDialogTitle')}
        description={t('settings.profile.mfaDialogDesc')}
        submitLabel={t('settings.profile.updatePassword')}
        onSubmit={change.send}
      />
    </SettingsSection>
  )
}

/** Profile, email and password, in page order. */
export function ProfileTab() {
  return (
    <>
      <ProfileSection />
      <EmailSection />
      <PasswordSection />
    </>
  )
}
