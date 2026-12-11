// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { MEDIA_BULK_LIMIT } from "@beechcms/core"
import { FolderMove } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export interface MediaSelectionBarProps {
  readonly count: number
  /** Without media:organize there is nothing to do with a selection but clear it. */
  readonly organize: boolean
  readonly onMove: () => void
  readonly onClear: () => void
}

export function MediaSelectionBar({ count, organize, onMove, onClear }: MediaSelectionBarProps) {
  const { t } = useTranslation()
  const tooMany = count > MEDIA_BULK_LIMIT

  return (
    <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2">
      <span className="mr-auto text-sm font-medium">{t("mediaLibrary.selection.count", { count })}</span>
      {organize &&
        (tooMany ? (
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button swallows pointer events; the span keeps the tooltip reachable. */}
              <span className="inline-flex">
                <Button variant="outline" size="sm" disabled>
                  <FolderMove className="size-4" />
                  {t("mediaLibrary.actions.moveTo")}
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>{t("mediaLibrary.selection.tooMany", { max: MEDIA_BULK_LIMIT })}</TooltipContent>
          </Tooltip>
        ) : (
          <Button variant="outline" size="sm" onClick={onMove}>
            <FolderMove className="size-4" />
            {t("mediaLibrary.actions.moveTo")}
          </Button>
        ))}
      <Button variant="ghost" size="sm" onClick={onClear}>
        {t("mediaLibrary.selection.clear")}
      </Button>
    </div>
  )
}
