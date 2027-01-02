// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Avatar text of a user: the initials of first and last name, else the first two letters of the email. */
export function userInitials(name: string | null | undefined, surname: string | null | undefined, email: string): string {
  const initials = [name, surname].map((part) => part?.trim().charAt(0) ?? "").join("")
  return (initials || email.slice(0, 2) || "??").toUpperCase()
}
