// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Avatar text of the profile page: the initials of first and last name, else the first two letters of the email. */
export function profileInitials(name: string | null, surname: string | null, email: string): string {
  if (name || surname) {
    const parts = []
    if (name) parts.push(name.trim())
    if (surname) parts.push(surname.trim())
    return parts.map(w => w[0]).join('').toUpperCase().slice(0, 2)
  }
  return email.slice(0, 2).toUpperCase()
}
