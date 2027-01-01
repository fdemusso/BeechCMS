// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ColumnDef } from "@tanstack/react-table"
import type { Seed } from "@beechcms/core"
import { More as MoreHorizontal, Text as Type, Hashtag as Hash, ToggleOff as ToggleLeft, Calendar, Code, FileText, File, Link as LinkIcon } from '@/components/icons'
import { toast } from "sonner"

import { FieldDisplay } from "@/components/fields"
import { IndicatorIcon } from "@/components/ui/indicator-icon"
import { RelativeTime } from "@/components/ui/relative-time"
import { getStatusTone, STATUS_TONE_DOT_CLASS } from "@/lib/status-tone"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { usePermissions } from "@/features/shared/hooks/use-permissions"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ALIGN_JUSTIFY_CLASS, getBranchAlign, type ColumnAlign } from "@/lib/column-alignment"
import { pendingDraftBadgeClass, shouldShowPendingDraftBadge } from "@/lib/pending-draft"

import {
  arePageRowsSelected,
  branchColumnBehavior,
  branchDisplay,
  DEFAULT_DATE_GROUP_PRECISION,
  togglePageRows,
  type ContentEntry,
  type DateGroupPrecision,
} from "@/lib/dynamic-columns"
import { formatBooleanAggregated, formatSum } from "@/lib/dynamic-columns-aggregation"

/** The header icon of each branch type; any other type shows a file. */
const TYPE_ICONS: Partial<Record<string, typeof File>> = {
  text: Type,
  number: Hash,
  boolean: ToggleLeft,
  date: Calendar,
  json: Code,
  richtext: FileText,
  relation: LinkIcon,
}

/** Wraps a header or cell so it follows the column alignment; left is the default and stays unwrapped. */
function alignContent(align: ColumnAlign, content: React.ReactNode) {
  if (align === "left") return content
  return <div className={`flex ${ALIGN_JUSTIFY_CLASS[align]}`}>{content}</div>
}

/**
 * Generates the unified React Table column definitions mapping.
 * Combines system columns (selection checkbox, ID, slug, status, timestamps, actions dropdown)
 * with dynamic data columns representing custom schema fields rendered via {@link FieldDisplay}.
 *
 * @param seed - Schema seed definition.
 * @param onEdit - Callback to edit a selected entry.
 * @param onDelete - Callback to delete a selected entry.
 * @param maxLengths - Map containing truncation options.
 * @param selectedIds - Currently selected row IDs (for bulk actions), or a getter read at cell render time
 *   so the column defs can stay referentially stable across selection changes.
 * @param onBulkDelete - Callback to trigger bulk delete.
 * @param datePrecision - The active grouping precision rules for dates.
 * @param translate - Localization translation function.
 * @param onBulkEdit - Callback to trigger bulk edit dialog.
 * @returns Column definitions list for TanStack Table.
 */
export function generateColumns(
  seed: Seed,
  onEdit: (id: string) => void,
  onDelete: (id: string) => void,
  maxLengths?: Record<string, number>,
  selectedIds: string[] | (() => string[]) = [],
  onBulkDelete?: (ids: string[]) => void,
  datePrecision: DateGroupPrecision = DEFAULT_DATE_GROUP_PRECISION,
  translate: (key: string, options?: any) => string = (key) => key,
  onBulkEdit?: (ids: string[]) => void
): ColumnDef<ContentEntry>[] {
  const fixedColumns: ColumnDef<ContentEntry>[] = [
    // Colonna Select (checkbox)
    {
      id: "select",
      enableResizing: false,
      size: 40,
      header: ({ table }) => (
        <Checkbox
          checked={arePageRowsSelected(table)}
          onCheckedChange={() => togglePageRows(table)}
          aria-label={translate("common.selectAll")}
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label={translate("common.selectRow")}
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },

    // Colonna di sistema: ID
    {
      id: "id",
      size: 140,
      minSize: 80,
      maxSize: 400,
      accessorFn: (row) => row.id,
      header: () => alignContent("center", "ID"),
      cell: ({ row }) =>
        alignContent(
          "center",
          <span className="font-mono text-xs truncate max-w-[8rem] block" title={row.original.id}>
            {row.original.id}
          </span>
        ),
      enableSorting: false,
    },

    // Colonna di sistema: Slug
    {
      id: "slug",
      size: 140,
      minSize: 80,
      maxSize: 400,
      accessorFn: (row) => row.slug,
      header: "Slug",
      cell: ({ row }) => {
        const slug = row.original.slug
        return <span className="text-muted-foreground text-sm">{slug ?? "—"}</span>
      },
      enableSorting: false,
    },

    // Colonna di sistema: Status (indicator dot + label)
    {
      id: "status",
      size: 140,
      minSize: 80,
      maxSize: 400,
      accessorFn: (row) => row.status,
      header: () => alignContent("center", translate("content.table.status")),
      cell: ({ row }) => {
        const status = (row.original.status ?? "").trim() || "—"
        const tone = getStatusTone(status)
        const hasPendingDraft = shouldShowPendingDraftBadge(
          row.original.status,
          row.original.has_pending_draft
        )
        return (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span className="inline-flex items-center gap-1.5">
              <IndicatorIcon colorClassName={STATUS_TONE_DOT_CLASS[tone]} aria-label={status} />
              <span className="text-sm">{status}</span>
            </span>
            {hasPendingDraft && (
              <Badge variant="outline" className={`text-xs ${pendingDraftBadgeClass}`}>
                {translate("content.table.pendingDraft")}
              </Badge>
            )}
          </div>
        )
      },
      enableSorting: false,
    },

    // System columns: timestamps
    {
      id: "updated_at",
      size: 140,
      minSize: 80,
      maxSize: 400,
      accessorFn: (row) => row.updated_at,
      header: translate("content.table.updated"),
      cell: ({ row }) => (
        <RelativeTime value={row.original.updated_at} className="text-sm text-muted-foreground" />
      ),
      enableSorting: false,
    },
    {
      id: "created_at",
      size: 140,
      minSize: 80,
      maxSize: 400,
      accessorFn: (row) => row.created_at,
      header: translate("content.table.created"),
      cell: ({ row }) => (
        <RelativeTime value={row.original.created_at} className="text-sm text-muted-foreground" />
      ),
      enableSorting: false,
    },
  ]

  // Colonne dinamiche: solo da seed.branches, cella = solo FieldDisplay
  const dynamicColumns: ColumnDef<ContentEntry>[] = seed.branches.map((branch) => {
    const IconComponent = TYPE_ICONS[branch.type] ?? File
    const align = getBranchAlign(branch)
    const baseColumn: ColumnDef<ContentEntry> = {
      ...branchColumnBehavior(branch, datePrecision),
      accessorFn: (row) => row.data[branch.alias],
      id: branch.alias,
      size: 170,
      minSize: 80,
      maxSize: 600,
      header: () => (
        <div className={`flex items-center gap-[0.5em] font-medium ${ALIGN_JUSTIFY_CLASS[align]}`}>
          <IconComponent className="h-[1em] w-[1em] shrink-0 text-muted-foreground" />
          <span>{branch.label}</span>
        </div>
      ),
    }

    // What a group row shows for the column
    if (branch.type === "date") {
      baseColumn.aggregatedCell = ({ getValue, row }) => {
        const count = row.subRows?.length ?? 0
        const label = getValue<string>()
        if (!label) return null
        return (
          <span className="text-xs text-muted-foreground">
            {label} · {translate("content.table.itemCount", { count })}
          </span>
        )
      }
    } else if (branch.type === "boolean") {
      baseColumn.aggregatedCell = ({ getValue }) => {
        const formatted = formatBooleanAggregated(getValue())
        return formatted ? (
          <span className="text-xs text-muted-foreground">{formatted}</span>
        ) : null
      }
    } else if (branch.type === "number") {
      baseColumn.aggregatedCell = ({ getValue, row }) => {
        const count = row.subRows?.length ?? 0
        return (
          <span className="text-xs text-muted-foreground">
            {formatSum(getValue(), count, translate)}
          </span>
        )
      }
    } else {
      // text, richtext, file, json e altri → solo conteggio
      baseColumn.aggregatedCell = ({ row }) => {
        const count = row.subRows?.length ?? 0
        return (
          <span className="text-xs text-muted-foreground">
            {translate("content.table.itemCount", { count })}
          </span>
        )
      }
    }

    const display = branchDisplay(branch, maxLengths?.[branch.alias])
    return {
      ...baseColumn,
      cell: ({ row }) =>
        alignContent(
          align,
          <FieldDisplay
            branch={display.branch}
            value={row.original.data[branch.alias]}
            options={display.options}
          />
        ),
    }
  })

  // Colonna Azioni (sempre ultima): Copia ID, Modifica via onEdit, Elimina via onDelete
  const actionsColumn: ColumnDef<ContentEntry> = {
    id: "actions",
    enableHiding: false,
    enableResizing: false,
    size: 48,
    cell: function ActionsCellRender({ row }) {
      const entry = row.original
      const currentSelectedIds = typeof selectedIds === "function" ? selectedIds() : selectedIds
      const hasBulkSelection = currentSelectedIds.length > 1
      const { can } = usePermissions()
      const canUpdate = can("content:update", seed.slug)
      const canDelete = can("content:delete", seed.slug)

      return (
        <div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-xs">
                <span className="sr-only">{translate("common.openMenu")}</span>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuLabel>{translate("content.actions.label")}</DropdownMenuLabel>
              {hasBulkSelection ? (
                <>
                  <DropdownMenuItem onClick={() => onBulkEdit?.(currentSelectedIds)} disabled={!canUpdate}>
                    {translate("bulkEdit.trigger")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => onBulkDelete?.(currentSelectedIds)}
                    className="text-status-danger-foreground focus:text-status-danger-foreground"
                    disabled={!canDelete}
                  >
                    {translate("common.action.delete")}
                    <DropdownMenuShortcut>{translate("common.keys.delete")}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                </>
              ) : (
                <>
                  <DropdownMenuItem
                    onClick={() => {
                      navigator.clipboard.writeText(entry.id).then(
                        () => toast.success(translate("common.copied")),
                        () => toast.error(translate("common.copyFailed"))
                      )
                    }}
                  >
                    {translate("content.actions.copyId")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => {
                      onEdit(entry.id)
                    }}
                    disabled={!canUpdate}
                  >
                    {translate("common.edit")}
                    <DropdownMenuShortcut>{translate("common.keys.enter")}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => onDelete(entry.id)}
                    className="text-status-danger-foreground focus:text-status-danger-foreground"
                    disabled={!canDelete}
                  >
                    {translate("common.action.delete")}
                    <DropdownMenuShortcut>{translate("common.keys.delete")}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )
    },
  }

  // "Last modified" sits at the far right, right before the actions column.
  const leadingColumns = fixedColumns.filter((column) => column.id !== "updated_at")
  const updatedAtColumns = fixedColumns.filter((column) => column.id === "updated_at")
  return [...leadingColumns, ...dynamicColumns, ...updatedAtColumns, actionsColumn]
}
