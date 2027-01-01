// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { problemCode } from "@/lib/http/api-error"

/** The i18n key of the reason the server refused to accept an invitation. */
export function acceptFailureKey(error: unknown): string {
  switch (problemCode(error)) {
    case "invitation-invalid":
    case "invitation-revoked":
      return "acceptInvite.invalidOrExpired"
    case "email-taken":
      return "acceptInvite.accountExists"
    case "validation-failed":
      return "acceptInvite.tooShort"
    default:
      return "acceptInvite.generic.error"
  }
}
