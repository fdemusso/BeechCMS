// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { InferRequestType, InferResponseType } from 'hono/client'
import type { rpc } from '@/lib/rpc'
import { isApiError, problemCode } from '@/lib/http/api-error'
import { TIMEZONES } from '@/components/ui/timezone-utils'

type SetupPayload = InferRequestType<typeof rpc.auth.setup.$post>['json']
export type SetupEnvironment = Extract<InferResponseType<typeof rpc.auth.setup.$get>, { environment: unknown }>['environment']
export type SetupTrack = SetupPayload['track']

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MIN_PASSWORD_LENGTH = 8
const FALLBACK_TIMEZONE = 'Europe/Rome'

/** The setup token travels in the URL fragment (`#token=…`), which the browser never sends to a server. */
export function readSetupToken(hash: string): string {
  return new URLSearchParams(hash.slice(1)).get('token') ?? ''
}

/** The browser's timezone when the picker offers it, else the fallback. */
export function initialTimezone(): string {
  try {
    const localTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (TIMEZONES.includes(localTimezone)) return localTimezone
  } catch {
    // Some browsers refuse to name their timezone; the fallback covers them.
  }
  return FALLBACK_TIMEZONE
}

export interface SetupCredentials {
  readonly setupToken: string
  readonly name: string
  readonly surname: string
  readonly email: string
  readonly password: string
  readonly confirm: string
}

/** The i18n key of the first rule the credentials step breaks, or null. */
export function credentialsProblem(credentials: SetupCredentials, tokenRequired: boolean): string | null {
  if (tokenRequired && !credentials.setupToken.trim()) return 'setup.token.required'
  if (!EMAIL_REGEX.test(credentials.email.trim())) return 'setup.emailInvalid'
  if (credentials.password.length < MIN_PASSWORD_LENGTH) return 'setup.passwordTooShort'
  if (credentials.password !== credentials.confirm) return 'setup.passwordMismatch'
  return null
}

/**
 * The field Enter moves to from `currentId`: the next empty one, wrapping around the step. Null when all are filled.
 * The names of the fields are also the ids of their inputs.
 */
export function nextEmptyCredential(
  credentials: SetupCredentials,
  tokenRequired: boolean,
  currentId: string,
): keyof SetupCredentials | null {
  const fields: (keyof SetupCredentials)[] = ['name', 'surname', 'email', 'password', 'confirm']
  if (tokenRequired) fields.unshift('setupToken')
  const current = fields.findIndex((field) => field === currentId)
  const ordered = [...fields.slice(current + 1), ...fields.slice(0, current + 1)]
  return ordered.find((field) => !credentials[field].trim()) ?? null
}

export interface SetupCompany {
  readonly name: string
  readonly website: string
  readonly abbreviation: string
}

/** `new URL` and not `URL.canParse`, which Safari has only since version 17. */
function isAbsoluteUrl(value: string): boolean {
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

/** The i18n key of the first rule the company step breaks, or null. */
export function companyProblem(company: SetupCompany): string | null {
  if (!company.name.trim()) return 'setup.companyNameRequired'
  if (!isAbsoluteUrl(company.website.trim())) return 'setup.companyWebsiteRequired'
  return null
}

export interface SetupForm {
  readonly track: SetupTrack
  readonly credentials: SetupCredentials
  readonly settings: { readonly language: string; readonly timezone: string; readonly currency: string }
  readonly loadDemoData: boolean
  readonly company: SetupCompany
}

/** The body of the setup request: demo data only on the developer track, the company only on the normal one. */
export function buildSetupPayload({ track, credentials, settings, loadDemoData, company }: SetupForm): SetupPayload {
  const account = {
    name: credentials.name.trim(),
    surname: credentials.surname.trim(),
    email: credentials.email.trim().toLowerCase(),
    password: credentials.password,
    settings,
  }
  if (track === 'developer') return { ...account, track, loadDemoData }
  return {
    ...account,
    track,
    company: {
      name: company.name.trim(),
      website: company.website.trim(),
      abbreviation: company.abbreviation.trim() || undefined,
    },
  }
}

/** Why the server refused the setup: a wrong token, a reason it names, or an unknown one (`title: null`). */
type SetupFailure = { readonly kind: 'token' } | { readonly kind: 'other'; readonly title: string | null }

export function setupFailure(error: unknown): SetupFailure {
  if (problemCode(error) === 'setup-token-invalid') return { kind: 'token' }
  return { kind: 'other', title: (isApiError(error) && error.data?.title) || null }
}
