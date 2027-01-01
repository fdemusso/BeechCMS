// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { z } from 'zod'
import type { Context } from 'hono'
import { ACCOUNT_LANGUAGES, LOGIN_PASSWORD_MAX_LENGTH, isLocaleCode, isValidAccountEmail, isValidActivityRetentionDays, isValidRetentionDays, totpCodeSchema } from '@beechcms/core'
import type { AppEnv } from '../../types'

/** Upper bound on content locales: each localized value holds one validated value per locale. */
export const MAX_LOCALES = 50

const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_LENGTH = 128
/** bcrypt hasha solo i primi 72 byte UTF-8; oltre viene ignorato silenziosamente */
const MAX_PASSWORD_BYTES = 72
const MAX_NAME_LENGTH = 100

export const PASSWORDS_REQUIRED_MESSAGE = 'Both currentPassword and newPassword are required'

function isUrl(value: string): boolean {
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

/**
 * Body of `PUT /settings`. The key order is the order the checks are reported in: the first issue
 * zod raises is the first thing the handler used to refuse. The stateful rule (the default locale
 * must be one of the locales) cannot live here and stays in the handler.
 */
export const updateSettingsRequestSchema = z.object({
  /** `null` or an empty string clears the title: it then follows the company name. */
  siteTitle: z.string().trim().nullable().optional(),
  defaultLanguage: z.string().trim().pipe(z.enum(['it', 'en'])).optional(),
  timezone: z.string().trim().optional(),
  currency: z.string().trim().optional(),
  company: z
    .object({
      name: z.string().trim().nullable().optional(),
      website: z.string().trim().refine((value) => value === '' || isUrl(value)).nullable().optional(),
      abbreviation: z.string().trim().nullable().optional(),
    })
    .nullable()
    .optional(),
  locales: z
    .array(z.string().refine(isLocaleCode))
    .min(1)
    .max(MAX_LOCALES)
    .refine((locales) => new Set(locales).size === locales.length)
    .optional(),
  defaultLocale: z.string().refine(isLocaleCode).optional(),
  trashRetentionDays: z.number().refine(isValidRetentionDays).optional(),
  activityRetentionDays: z.number().refine(isValidActivityRetentionDays).optional(),
  securityActivityRetentionDays: z.number().refine(isValidActivityRetentionDays).optional(),
})

export const EMAIL_NOT_A_PROFILE_FIELD_MESSAGE = 'The email changes with POST /api/settings/email-change'

/** Body of `PUT /settings/profile`. At least one field must be present: the handler checks that. */
export const updateProfileRequestSchema = z.object({
  /** Refused, not ignored: a caller must not believe that the address changed. */
  email: z.never({ error: EMAIL_NOT_A_PROFILE_FIELD_MESSAGE }).optional(),
  name: z.string().trim().max(MAX_NAME_LENGTH).optional(),
  surname: z.string().trim().max(MAX_NAME_LENGTH).optional(),
})

/** Body of `POST /settings/email-change`. The credentials are read only when no confirmation window is open. */
export const requestEmailChangeSchema = z.object({
  newEmail: z.string().trim().toLowerCase().refine(isValidAccountEmail),
  currentPassword: z.string().max(LOGIN_PASSWORD_MAX_LENGTH).optional(),
  mfaCode: totpCodeSchema.optional(),
})

/** Body of `POST /settings/email-change/confirm`: the token of the link. */
export const confirmEmailChangeSchema = z.object({ token: z.string().min(1).max(256) })

const requiredPassword = z.string({ error: PASSWORDS_REQUIRED_MESSAGE }).min(1, PASSWORDS_REQUIRED_MESSAGE)

/** Body of `PUT /settings/password`. Each rule carries the message the endpoint answers with. */
export const changePasswordRequestSchema = z.object({
  /** Omitted while a confirmation window is open; the handler then checks the credentials itself. */
  currentPassword: z.string({ error: PASSWORDS_REQUIRED_MESSAGE }).max(LOGIN_PASSWORD_MAX_LENGTH, 'Password is too long').optional(),
  mfaCode: totpCodeSchema.optional(),
  newPassword: requiredPassword
    .min(MIN_PASSWORD_LENGTH, `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`)
    .max(MAX_PASSWORD_LENGTH, 'Password is too long')
    .refine((password) => new TextEncoder().encode(password).length <= MAX_PASSWORD_BYTES, {
      error: `Password must not exceed ${MAX_PASSWORD_BYTES} bytes when UTF-8 encoded`,
    }),
})

const reauthPassword = z.string().min(1).max(LOGIN_PASSWORD_MAX_LENGTH)

/** Body of `POST /settings/reauth`: the password, plus the code when MFA is active. */
export const reauthRequestSchema = z.object({ password: reauthPassword, code: totpCodeSchema.optional() })

/** Body of `POST /settings/mfa/enrolment/confirm`. */
export const confirmMfaRequestSchema = z.object({ code: totpCodeSchema })

/** Body of `POST /settings/mfa/disable`: always a fresh strong re-auth, never the window (brief rule 10). */
export const disableMfaRequestSchema = reauthRequestSchema

/** Refusal shared by the settings body routes: a body that is not an object, else the first issue's message. */
export function rejectInvalidBody(context: Context<AppEnv>, error: z.ZodError) {
  const notAnObject = error.issues.some((issue) => issue.path.length === 0)
  return context.json({ error: notAnObject ? 'Invalid JSON body' : error.issues[0].message }, 400)
}

/** Body of `PUT /settings/avatar`: the avatar URL, or `null` to clear it. */
export const updateAvatarRequestSchema = z.object({
  avatarUrl: z.string().trim().nullable(),
})

/** Body of `PUT /settings/language`. */
export const updateLanguageRequestSchema = z.object({ language: z.enum(ACCOUNT_LANGUAGES) })

/** Body of `PUT /settings/notifications`. A preference left out is switched off. */
export const updateNotificationPrefsRequestSchema = z.object({
  contentCreate: z.boolean().default(false),
  contentUpdate: z.boolean().default(false),
  contentDelete: z.boolean().default(false),
  mediaUpload: z.boolean().default(false),
})
