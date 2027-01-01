// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useEffect, useRef } from "react"

/** Distance between the panel and the window's edge, and between the panel and the toasts above it. */
const PAGE_GAP_PX = 16

/** While the panel holds the window's corner, toasts stack above it instead of covering it. */
export function useToastsAbove(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const panel = ref.current
    if (!enabled || !panel || typeof ResizeObserver === "undefined") return
    const root = document.documentElement
    const observer = new ResizeObserver(() => {
      if (panel.offsetHeight === 0) root.style.removeProperty("--toaster-bottom")
      else root.style.setProperty("--toaster-bottom", `${panel.offsetHeight + 2 * PAGE_GAP_PX}px`)
    })
    observer.observe(panel)
    return () => {
      observer.disconnect()
      root.style.removeProperty("--toaster-bottom")
    }
  }, [enabled])

  return ref
}
