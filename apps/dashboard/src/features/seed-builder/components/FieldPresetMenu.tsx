// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { ChevronDown, Globe, Image, Link } from "@/components/icons"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { FIELD_PRESET_IDS, type FieldPresetId } from "../lib/field-presets"

export interface FieldPresetMenuProps {
  onSelect: (id: FieldPresetId) => void
}

const PRESET_ICONS = { image: Image, seo: Globe, cta: Link } satisfies Record<FieldPresetId, unknown>

/** Menu of the ready-made `group` fields, offered next to the quick add. */
export function FieldPresetMenu({ onSelect }: FieldPresetMenuProps) {
  const { t } = useTranslation()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline">
          {t("seedBuilder.presets.title")}
          <ChevronDown className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        {FIELD_PRESET_IDS.map((id) => {
          const Icon = PRESET_ICONS[id]
          return (
            <DropdownMenuItem key={id} onSelect={() => onSelect(id)}>
              <Icon className="size-4" />
              <span className="flex flex-col">
                <span className="text-sm font-medium">{t(`seedBuilder.presets.${id}.name`)}</span>
                <span className="text-xs text-muted-foreground">{t(`seedBuilder.presets.${id}.description`)}</span>
              </span>
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
