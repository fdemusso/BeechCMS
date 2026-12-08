// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { Plus, ChevronDown } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { NewEntryTemplateMenu } from "../types"

export interface NewEntryButtonProps {
  readonly canCreate: boolean
  readonly onCreate: () => void
  /** Content type name shown in the templates header (labelPlural ?? label). */
  readonly seedLabel: string
  /** Omitted: no templates trigger, only the New button. */
  readonly templateMenu?: NewEntryTemplateMenu
}

const MENU_NOTE_CLASS = "px-2 pb-2 text-sm text-muted-foreground"

/** The body of the templates menu: loading, error, the template list or the empty state. */
function TemplateMenuBody({ templateMenu }: { readonly templateMenu: NewEntryTemplateMenu }) {
  const { t } = useTranslation()
  const { templates, isError, canManage, onApply } = templateMenu

  if (isError) {
    return <p className="px-2 pb-2 text-sm text-status-danger-foreground">{t("toolbar.newEntry.templates.loadFailed")}</p>
  }
  if (templates === undefined) {
    return <p className={MENU_NOTE_CLASS}>{t("common.loading")}</p>
  }
  if (templates.length > 0) {
    return (
      <>
        {templates.map((template) => (
          <DropdownMenuItem key={template.id} onSelect={() => onApply(template.id)}>
            <span className="truncate">{template.name}</span>
          </DropdownMenuItem>
        ))}
      </>
    )
  }
  return (
    <p className={MENU_NOTE_CLASS}>
      {canManage ? t("toolbar.newEntry.templates.description") : t("toolbar.newEntry.templates.emptyReadOnly")}
    </p>
  )
}

export function NewEntryButton({ canCreate, onCreate, seedLabel, templateMenu }: NewEntryButtonProps) {
  const { t } = useTranslation()

  const group = (
    <div className="inline-flex">
      <Button
        variant="default"
        size="sm"
        className={templateMenu ? "rounded-r-none gap-1.5 bg-clip-border" : "gap-1.5"}
        onClick={onCreate}
        disabled={!canCreate}
      >
        <Plus className="size-4" />
        {t("siteHeader.new")}
      </Button>
      {templateMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="default"
              size="sm"
              className="rounded-l-none border-l-primary-foreground/20 bg-clip-border px-1.5"
              aria-label={t("toolbar.newEntry.moreOptions")}
              disabled={!canCreate}
            >
              <ChevronDown className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuLabel>{t("toolbar.newEntry.templates.title", { label: seedLabel })}</DropdownMenuLabel>
            <TemplateMenuBody templateMenu={templateMenu} />
            {templateMenu.canManage && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={templateMenu.onNewTemplate}>
                  <Plus className="size-4" />
                  {t("toolbar.newEntry.newTemplate")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )

  if (canCreate) return group

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{group}</span>
      </TooltipTrigger>
      <TooltipContent side="bottom">{t("toolbar.newEntry.missingPermission")}</TooltipContent>
    </Tooltip>
  )
}
