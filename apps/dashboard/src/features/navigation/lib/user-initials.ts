// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Avatar text of the sidebar: the first two letters of the name, else of the email. */
export function userInitials(name: string, email: string): string {
  if (name && name.length >= 2) {
    return name.slice(0, 2).toUpperCase()
  }
  if (email && email.length >= 2) {
    return email.slice(0, 2).toUpperCase()
  }
  return "??"
}
