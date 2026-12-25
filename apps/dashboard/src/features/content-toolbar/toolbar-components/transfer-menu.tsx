// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import type { Seed } from "@beechcms/core"
import { Export, Import } from "@/components/icons"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { usePermissions } from "@/features/shared/hooks/use-permissions"

export interface TransferMenuProps {
  readonly seed: Seed
  readonly onOpenExport?: () => void
  readonly onOpenImport?: () => void
}

export function TransferMenu({ seed, onOpenExport, onOpenImport }: TransferMenuProps) {
  const { t } = useTranslation()
  const { can } = usePermissions()

  const showExportGroup = can("content:read", seed.slug) && !!onOpenExport
  const showImportRow = can("content:create", seed.slug) && !!onOpenImport

  if (!showExportGroup && !showImportRow) return null

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={t("transfer.menu.tooltip")}>
              <Export className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{t("transfer.menu.tooltip")}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-64">
        {showExportGroup && (
          <DropdownMenuItem onSelect={() => onOpenExport?.()}>
            <Export className="size-4" />
            {t("transfer.menu.export")}
          </DropdownMenuItem>
        )}
        {showExportGroup && showImportRow && <DropdownMenuSeparator />}
        {showImportRow && (
          <DropdownMenuItem onSelect={() => onOpenImport?.()}>
            <Import className="size-4" />
            {t("transfer.menu.import")}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
