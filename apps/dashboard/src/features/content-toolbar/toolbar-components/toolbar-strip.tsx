// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

export interface ToolbarStripProps {
  readonly children: ReactNode
  /** What the strip sits on: content scrolls under it, so it takes that surface's colour. */
  readonly surface?: "page" | "dialog"
}

/** The sticky strip at the top of the page body, or of a dialog's scrolling area, that holds the switcher row and the filter banners. */
export function ToolbarStrip({ children, surface = "page" }: ToolbarStripProps) {
  return (
    <div className={cn("sticky top-0 z-10 backdrop-blur-sm", surface === "dialog" ? "bg-popover/95" : "bg-background/95")}>
      <Card className="py-3 border-0 ring-0 bg-transparent shadow-none rounded-none">
        <CardContent className="px-4 py-0">{children}</CardContent>
      </Card>
    </div>
  )
}
