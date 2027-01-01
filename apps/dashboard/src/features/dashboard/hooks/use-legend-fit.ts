// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useCallback, useLayoutEffect, useState } from "react"
import { useElementWidth } from "@/hooks/use-element-width"
import { legendEntriesThatFit } from "../lib/legend-fit"

/**
 * Keeps a chart legend on one row. `rulerRef` goes on a hidden copy of the entries at their natural width, with the
 * "+N more" button last; `contentKey` changes whenever their text does.
 */
export function useLegendFit(count: number, contentKey: string) {
  const { ref: rowRef, width } = useElementWidth<HTMLDivElement>()
  const [ruler, setRuler] = useState<HTMLElement | null>(null)
  const [fitting, setFitting] = useState(count)

  const measure = useCallback(() => {
    if (!ruler) return
    const widths = Array.from(ruler.children, (child) => (child as HTMLElement).offsetWidth)
    const moreWidth = widths.pop() ?? 0
    const gap = Number.parseFloat(getComputedStyle(ruler).columnGap) || 0
    setFitting(legendEntriesThatFit(widths, moreWidth, gap, width ?? 0))
  }, [ruler, width])

  useLayoutEffect(measure, [measure, contentKey])

  return { rowRef, rulerRef: setRuler, fitting }
}
