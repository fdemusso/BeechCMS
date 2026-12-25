// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { resolveKanbanConfig, resolveKanbanColumns } from "@beechcms/core"
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu"
import { ScrollArea } from "@/components/ui/scroll-area"
import { RowVertical as Rows3, Eye, Layout as LayoutIcon, SliderHorizontal } from "@/components/icons"
import type { ViewSettingsSectionProps } from "@/features/shared"

/** The Kanban View Type's own settings-menu items (axis group-by, visible columns, card display and layout). The menu hosts them in its "Layout & style" group. */
export function KanbanSettingsSection({ seed, layout, onClose, onOpenConfigDialog }: ViewSettingsSectionProps) {
  const { t } = useTranslation()
  const kanbanCompat = resolveKanbanConfig(seed)
  const candidates = kanbanCompat.compatible ? kanbanCompat.candidates : []
  const axisBranch = seed.branches.find((b) => b.id === layout.kanban.axisBranchId)
  const kanbanCols = axisBranch ? resolveKanbanColumns(axisBranch) : []
  const hiddenColumnValues = new Set(layout.kanban.hiddenColumnValues ?? [])

  if (candidates.length === 0) return null

  const conditionalFormatsActive = layout.conditionalFormats.some((rule) => rule.enabled)
  const colorColumns = layout.kanban.colorColumns ?? true
  const cardSize = layout.kanban.cardSize ?? "comfortable"
  const wrapTitle = layout.kanban.wrapTitle ?? true
  const showFieldLabels = layout.kanban.showFieldLabels ?? true
  const patch = (next: Partial<typeof layout.kanban>) => layout.setKanban({ ...layout.kanban, ...next })
  // Display options apply in place: the menu stays open so several can be set in one visit.
  const keepOpen = (event: Event) => event.preventDefault()
  // A new axis has its own columns, so the sort and the hidden columns of the old one do not carry over.
  const selectAxis = (axisBranchId: string) => {
    patch({
      axisBranchId,
      sort: null,
      hiddenColumnValues: [],
      collapsedColumnValues: layout.kanban.collapsedColumnValues ?? [],
    })
    onClose()
  }
  const setColumnVisible = (value: string, visible: boolean) => {
    const hidden = new Set(hiddenColumnValues)
    if (visible) hidden.delete(value)
    else hidden.add(value)
    patch({
      sort: null,
      hiddenColumnValues: [...hidden],
      collapsedColumnValues: layout.kanban.collapsedColumnValues ?? [],
    })
  }

  return (
    <>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <Rows3 className="size-4" />
          {t("toolbar.settings.groupBy")}
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent className="w-64">
            <DropdownMenuLabel>{t("toolbar.settings.groupBy")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={layout.kanban.axisBranchId ?? ""} onValueChange={selectAxis}>
              {candidates.map((c) => (
                <DropdownMenuRadioItem key={c.branchId} value={c.branchId}>
                  <span className="truncate">{c.label}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>

      {axisBranch && kanbanCols.length > 0 && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Eye className="size-4" />
            {t("toolbar.settings.visibleColumns")}
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent className="w-64">
              <DropdownMenuLabel>{t("toolbar.settings.columnVisibility")}</DropdownMenuLabel>
              <ScrollArea className="max-h-56">
                {kanbanCols.map(({ value, label }) =>
                  value === null ? null : (
                    <DropdownMenuCheckboxItem
                      key={value}
                      checked={!hiddenColumnValues.has(value)}
                      onSelect={keepOpen}
                      onCheckedChange={(visible) => setColumnVisible(value, visible)}
                    >
                      <span className="truncate">{label}</span>
                    </DropdownMenuCheckboxItem>
                  )
                )}
              </ScrollArea>
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      )}

      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <SliderHorizontal className="size-4" />
          {t("toolbar.settings.kanbanCardDisplay")}
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent className="w-64">
            <DropdownMenuLabel>{t("toolbar.settings.kanbanCardSize")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={cardSize}>
              {(["comfortable", "compact"] as const).map((size) => (
                <DropdownMenuRadioItem
                  key={size}
                  value={size}
                  onSelect={(event) => {
                    keepOpen(event)
                    patch({ cardSize: size })
                  }}
                >
                  <span className="truncate">{t(`toolbar.settings.kanbanCardSize_${size}`)}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={colorColumns && !conditionalFormatsActive}
              disabled={conditionalFormatsActive}
              onSelect={keepOpen}
              onCheckedChange={(checked) => patch({ colorColumns: checked })}
            >
              {conditionalFormatsActive ? t("toolbar.settings.kanbanColorColumnsLocked") : t("toolbar.settings.kanbanColorColumns")}
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem
              checked={wrapTitle}
              onSelect={keepOpen}
              onCheckedChange={(checked) => patch({ wrapTitle: checked })}
            >
              {t("toolbar.settings.kanbanWrapTitle")}
            </DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem
              checked={showFieldLabels}
              onSelect={keepOpen}
              onCheckedChange={(checked) => patch({ showFieldLabels: checked })}
            >
              {t("toolbar.settings.kanbanShowFieldLabels")}
            </DropdownMenuCheckboxItem>
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>

      <DropdownMenuItem
        onSelect={() => {
          onOpenConfigDialog()
          onClose()
        }}
      >
        <LayoutIcon className="size-4" />
        {t("kanban.cardConfig.openConfig")}
      </DropdownMenuItem>
    </>
  )
}
