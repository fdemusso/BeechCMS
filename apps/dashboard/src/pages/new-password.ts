// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_LENGTH = 128

/** The rules of a password typed twice. Each page that asks for one has its own message for every rule. */
type NewPasswordProblem = "mismatch" | "tooShort" | "tooLong"

/** The first rule the new password breaks, or null. */
export function newPasswordProblem(password: string, confirm: string): NewPasswordProblem | null {
  if (password !== confirm) return "mismatch"
  if (password.length < MIN_PASSWORD_LENGTH) return "tooShort"
  if (password.length > MAX_PASSWORD_LENGTH) return "tooLong"
  return null
}
