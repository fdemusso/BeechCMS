// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { Edit, FolderMove, More, Trash2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

export interface MediaItemMenuProps {
  readonly onRename: () => void
  readonly onMove: () => void
  /** Folders only: absent for files. */
  readonly onDelete?: () => void
  /** Why delete is unavailable (the folder is not empty); the item is disabled while this is set. */
  readonly deleteDisabledReason?: string
  readonly className?: string
}

/** Rename, move and (folders) delete. Shown only to viewers holding media:organize. */
export function MediaItemMenu({ onRename, onMove, onDelete, deleteDisabledReason, className }: MediaItemMenuProps) {
  const { t } = useTranslation()

  return (
    // The menu sits inside clickable tiles and rows: its events must not select or open the item.
    <div className={cn("shrink-0", className)} onClick={(event) => event.stopPropagation()}>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={t("common.action.moreActions")}>
                <More className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{t("common.action.moreActions")}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onRename}>
            <Edit className="size-4" />
            {t("mediaLibrary.actions.rename")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onMove}>
            <FolderMove className="size-4" />
            {t("mediaLibrary.actions.moveTo")}
          </DropdownMenuItem>
          {onDelete && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="block">
                  <DropdownMenuItem variant="destructive" disabled={deleteDisabledReason !== undefined} onSelect={onDelete}>
                    <Trash2 className="size-4" />
                    {t("common.action.delete")}
                  </DropdownMenuItem>
                </span>
              </TooltipTrigger>
              {deleteDisabledReason !== undefined && <TooltipContent side="left">{deleteDisabledReason}</TooltipContent>}
            </Tooltip>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
