// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useState } from "react"

import { gravatarUrl } from "@/lib/gravatar"

/**
 * Avatar address for `email`, or an empty string while it is unknown or cannot be computed, so the
 * caller shows its fallback. An address is never returned for another email than the current one.
 */
export function useGravatarUrl(email: string): string {
  const [avatar, setAvatar] = useState({ email: "", url: "" })

  useEffect(() => {
    if (!email) return
    let isCurrent = true
    gravatarUrl(email)
      .then((url) => {
        if (isCurrent && url) setAvatar({ email, url })
      })
      .catch(() => {
        // The avatar is decoration: the initials stay.
      })
    return () => {
      isCurrent = false
    }
  }, [email])

  return avatar.email === email ? avatar.url : ""
}
