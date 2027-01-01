// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { problemCode } from "@/lib/http/api-error"

/** Problem `type`s of the account-security routes (API `SECURITY_PROBLEMS`) → locale key of the message shown in the form. */
export const SECURITY_PROBLEM_MESSAGES = {
  "invalid-credentials": "settings.security.twoFactor.errors.invalidCredentials",
  "mfa-code-required": "settings.security.twoFactor.errors.codeRequired",
  "reauth-required": "settings.security.twoFactor.errors.reauthRequired",
  "session-required": "settings.security.twoFactor.errors.sessionRequired",
  "rate-limited": "settings.security.twoFactor.errors.rateLimited",
  "mfa-unavailable": "settings.security.twoFactor.errors.unavailable",
  "mfa-not-configured": "settings.security.twoFactor.errors.notConfigured",
  "mfa-already-active": "settings.security.twoFactor.errors.stale",
  "mfa-no-pending-enrolment": "settings.security.twoFactor.errors.stale",
  "mfa-not-enrolled": "settings.security.twoFactor.errors.stale",
  "mfa-invalid-code": "settings.security.twoFactor.errors.invalidCode",
  "email-not-configured": "settings.emailChange.errors.notConfigured",
  "email-unchanged": "settings.emailChange.errors.unchanged",
  "email-change-invalid": "settings.emailChange.errors.invalidLink",
} as const

export type SecurityProblem = keyof typeof SECURITY_PROBLEM_MESSAGES

/** The known problem of `error`, or null for anything else (network, 500, a non-security 4xx). */
export function securityProblem(error: unknown): SecurityProblem | null {
  const code = problemCode(error)
  return code !== null && Object.hasOwn(SECURITY_PROBLEM_MESSAGES, code) ? (code as SecurityProblem) : null
}

/** Locale key for `error`: its problem's message, else `settings.security.twoFactor.errors.generic`. */
export function securityProblemMessageKey(error: unknown): string {
  const problem = securityProblem(error)
  return problem ? SECURITY_PROBLEM_MESSAGES[problem] : "settings.security.twoFactor.errors.generic"
}
