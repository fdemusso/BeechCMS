// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { MEDIA_BULK_LIMIT } from "@beechcms/core"
import { FolderMove, Trash2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export interface MediaSelectionBarProps {
  readonly count: number
  /** Without media:organize there is nothing to do with a selection but clear it. */
  readonly organize: boolean
  readonly onMove: () => void
  readonly onClear: () => void
  /** Absent when the viewer holds neither media:delete nor media:delete_any. */
  readonly onDelete?: () => void
  /** Why the selection cannot be deleted; the button is disabled with this tooltip while set. */
  readonly deleteDisabledReason?: string
}

export function MediaSelectionBar({ count, organize, onMove, onClear, onDelete, deleteDisabledReason }: MediaSelectionBarProps) {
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
      {onDelete &&
        (deleteDisabledReason !== undefined ? (
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button swallows pointer events; the span keeps the tooltip reachable. */}
              <span className="inline-flex">
                <Button variant="outline" size="sm" disabled>
                  <Trash2 className="size-4" />
                  {t("mediaLibrary.actions.delete")}
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>{deleteDisabledReason}</TooltipContent>
          </Tooltip>
        ) : (
          <Button variant="outline" size="sm" onClick={onDelete}>
            <Trash2 className="size-4" />
            {t("mediaLibrary.actions.delete")}
          </Button>
        ))}
      <Button variant="ghost" size="sm" onClick={onClear}>
        {t("mediaLibrary.selection.clear")}
      </Button>
    </div>
  )
}
