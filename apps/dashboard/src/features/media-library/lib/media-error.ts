// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isApiError } from "@/lib/http/api-error"

/** The `media_*` code of a library refusal (`{ error: 'media_…' }`), or null. */
export function mediaErrorCode(error: unknown): string | null {
  const code = isApiError(error) ? error.data?.error : undefined
  return typeof code === "string" && code.startsWith("media_") ? code : null
}
