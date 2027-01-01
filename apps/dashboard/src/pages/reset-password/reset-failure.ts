// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isApiError } from "@/lib/http/api-error"

interface ResetFailure {
  readonly messageKey: string
  /** The account has two-factor on: ask for the code. */
  readonly needsCode?: boolean
  /** The code was wrong: empty its field. */
  readonly clearCode?: boolean
}

/** What a refused password reset says, and what it asks of the form. */
export function describeResetFailure(error: unknown): ResetFailure {
  if (!isApiError(error)) return { messageKey: "resetPassword.generic.error" }
  const code = error.data?.code
  if (error.status === 400 && code === "mfa_required") return { messageKey: "resetPassword.mfa.required", needsCode: true }
  if (error.status === 400 && code === "mfa_invalid") return { messageKey: "resetPassword.mfa.invalid", clearCode: true }
  if (error.status === 400) return { messageKey: "resetPassword.invalidToken" }
  if (error.status === 429) return { messageKey: "resetPassword.mfa.tooManyAttempts" }
  if (error.status === 503 && code === "mfa_unavailable") return { messageKey: "resetPassword.mfa.unavailable" }
  return { messageKey: "resetPassword.generic.error" }
}
