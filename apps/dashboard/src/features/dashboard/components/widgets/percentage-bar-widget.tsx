// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { PercentageSquare } from "@/components/icons"
import type { PercentageBarWidgetConfig } from "@beechcms/core"
import { useShares } from "../../hooks/use-shares"
import { ShareBar } from "./_parts/share-bar"
import { SharesFrame, SharesReadout } from "./_parts/shares-frame"

export function PercentageBarWidget({ config, title }: { config: PercentageBarWidgetConfig; title: string }) {
  const shares = useShares(config)
  return (
    <SharesFrame title={title} icon={PercentageSquare} shares={shares} skeletonClassName="h-24">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="min-w-0">
          <SharesReadout shares={shares} />
        </div>
        <ShareBar slices={shares.shown} highlighted={shares.current?.key ?? null} onHighlight={shares.highlight} />
      </div>
    </SharesFrame>
  )
}
