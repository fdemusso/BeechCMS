// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { Edit, FolderMove, More, Trash2 } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

export interface MediaItemActions {
  readonly onRename?: () => void
  readonly onMove?: () => void
  readonly onDelete?: () => void
  /** Why delete is unavailable (a folder that is not empty); the item is disabled while this is set. */
  readonly deleteDisabledReason?: string
  /** Label of the delete item; a file's delete opens a dialog, so it reads "Delete…". Defaults to the generic verb. */
  readonly deleteLabel?: string
}

export interface MediaItemMenuProps extends MediaItemActions {
  readonly className?: string
}

/** The items shared by the "more" button and the right-click menu, so the two never drift apart. */
function MediaItemActionItems({
  Item,
  onRename,
  onMove,
  onDelete,
  deleteDisabledReason,
  deleteLabel,
}: MediaItemActions & { readonly Item: typeof DropdownMenuItem | typeof ContextMenuItem }) {
  const { t } = useTranslation()

  return (
    <>
      {onRename && (
        <Item onSelect={onRename}>
          <Edit className="size-4" />
          {t("mediaLibrary.actions.rename")}
        </Item>
      )}
      {onMove && (
        <Item onSelect={onMove}>
          <FolderMove className="size-4" />
          {t("mediaLibrary.actions.moveTo")}
        </Item>
      )}
      {onDelete && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="block">
              <Item variant="destructive" disabled={deleteDisabledReason !== undefined} onSelect={onDelete}>
                <Trash2 className="size-4" />
                {deleteLabel ?? t("common.action.delete")}
              </Item>
            </span>
          </TooltipTrigger>
          {deleteDisabledReason !== undefined && <TooltipContent side="left">{deleteDisabledReason}</TooltipContent>}
        </Tooltip>
      )}
    </>
  )
}

/** Rename, move and delete; each item renders only when its handler is given. */
export function MediaItemMenu({ className, ...actions }: MediaItemMenuProps) {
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
          <MediaItemActionItems Item={DropdownMenuItem} {...actions} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * Opens the same actions on right-click over `children` (one tile or row, passed through as the trigger).
 * Renders `children` untouched when no action is available.
 */
export function MediaItemContextMenu({ children, ...actions }: MediaItemActions & { readonly children: ReactNode }) {
  if (!actions.onRename && !actions.onMove && !actions.onDelete) return children

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <MediaItemActionItems Item={ContextMenuItem} {...actions} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** The items of the right-click menu, for a host that owns the menu itself (a table row). */
export function MediaItemContextItems(actions: MediaItemActions) {
  return <MediaItemActionItems Item={ContextMenuItem} {...actions} />
}
