// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"

const GROUP_STORAGE_PREFIX = "beech:sidebar-group:"

/** Open/closed state of a group, remembered per label. Storage can throw or be empty: the group then starts open. */
export function useGroupOpen(label: string | undefined) {
  const [open, setOpenState] = useState(() => {
    if (!label) return true
    try {
      return localStorage.getItem(GROUP_STORAGE_PREFIX + label) !== "closed"
    } catch {
      return true
    }
  })
  const setOpen = (next: boolean) => {
    setOpenState(next)
    if (!label) return
    try {
      localStorage.setItem(GROUP_STORAGE_PREFIX + label, next ? "open" : "closed")
    } catch {
      // per-viewer convenience only
    }
  }
  return [open, setOpen] as const
}
