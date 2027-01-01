// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useLayoutEffect, useRef } from "react"
import type { Seed } from "@beechcms/core"
import { clearLayoutDraft, loadLayoutDraft } from "./layout-draft-storage"

interface ResumedLayoutWorkArgs {
  readonly seed: Seed | null | undefined
  readonly builderMode: boolean
  readonly canEditLayout: boolean
  readonly openBuilder: () => void
}

/**
 * A reload cuts layout work short and leaves its draft in session storage (leaving the builder on purpose
 * removes it). Picks the work up where it stopped: reopens the builder, which restores the draft. Once per
 * dialog, before paint, so the form never flashes. A draft the server layout has outgrown is dropped.
 */
export function useResumedLayoutWork({ seed, builderMode, canEditLayout, openBuilder }: ResumedLayoutWorkArgs): void {
  const hasChecked = useRef(false)
  useLayoutEffect(() => {
    if (hasChecked.current || !seed || builderMode || !canEditLayout) return
    hasChecked.current = true
    const { status } = loadLayoutDraft(seed)
    if (status === "ready") openBuilder()
    else if (status === "stale") clearLayoutDraft(seed.slug)
  }, [seed, builderMode, canEditLayout, openBuilder])
}
