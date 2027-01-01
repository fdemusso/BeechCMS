// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.

import { compareText } from "@/lib/locale"
import * as React from "react"
import { useTranslation } from "react-i18next"
import { useNavigate, Link } from "react-router-dom"
import { formatDistanceToNow } from "date-fns"
import { dateFnsLocaleFor } from "@/lib/date-locale"
import type { ColumnDef, SortingState, VisibilityState } from "@tanstack/react-table"
import { More as MoreHorizontal } from '@/components/icons'
import { toast } from "sonner"
import type { Seed } from "@beechcms/core"
import { AppShell, PageBody, PageHeader } from "@/features/navigation"
import { DataTable } from "@/components/ui/data-table"
import { SmallCta } from "@/components/ui/small-cta"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"
import { usePermissions } from "@/features/shared/hooks/use-permissions"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  ContentToolbar,
  type UserViewInstance,
  type ToolbarFiltersState,
  DEFAULT_VIEW_SETTINGS,
} from "@/features/content-toolbar"
import {
  useGlobalDrafts,
  usePublishDraft,
  useDiscardDraft,
  DraftDiffSheet,
  type DraftSummary,
} from "@/features/drafts"
import { useSchema } from "@/features/schema"
import { isApiError } from "@/lib/http/api-error"
import { matchesFilterGroupStrict } from "@/lib/filter-dsl"

async function gravatarUrl(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase()
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized))
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("")
  return `https://www.gravatar.com/avatar/${hex}?d=mp&s=40`
}

function UserCell({ name, email }: Readonly<{ name: string | null; email: string }>) {
  const [src, setSrc] = React.useState("")
  React.useEffect(() => {
    if (email) gravatarUrl(email).then(setSrc)
  }, [email])
  const displayName = name ?? email ?? "—"
  const initials = displayName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("")
  return (
    <div className="flex items-center gap-2">
      <Avatar size="sm">
        <AvatarImage src={src} alt={displayName} />
        <AvatarFallback>{initials}</AvatarFallback>
      </Avatar>
      <span>{displayName}</span>
    </div>
  )
}

function getDraftFieldValue(draft: DraftSummary, columnId: string): unknown {
  switch (columnId) {
    case "seedLabel": return draft.seedLabel
    case "title": return draft.title
    case "updatedAt": return new Date(draft.updatedAt * 1000).toISOString().slice(0, 10)
    case "lastModifiedBy": return draft.lastModifiedBy.name ?? draft.lastModifiedBy.email
    default: return undefined
  }
}

function SeedLabelCell({ row }: Readonly<{ row: { original: DraftSummary } }>) {
  return <Badge variant="outline">{row.original.seedLabel}</Badge>
}

function StateBadge({ hasPendingChanges }: Readonly<{ hasPendingChanges: boolean }>) {
  const { t } = useTranslation()
  return <Badge variant="outline">{t(hasPendingChanges ? "drafts.state.pending" : "drafts.state.neverPublished")}</Badge>
}

function TitleCell({ row }: Readonly<{ row: { original: DraftSummary } }>) {
  return (
    <div className="flex items-center gap-2">
      <Link
        to={`/content/${row.original.seedSlug}/${row.original.id}`}
        state={{ isDraftContext: true }}
        className="font-medium hover:opacity-80 transition-opacity text-foreground"
      >
        {row.original.title}
      </Link>
      <StateBadge hasPendingChanges={row.original.hasPendingChanges} />
    </div>
  )
}

function LastModifiedByCell({ row }: Readonly<{ row: { original: DraftSummary } }>) {
  return (
    <UserCell
      name={row.original.lastModifiedBy.name}
      email={row.original.lastModifiedBy.email}
    />
  )
}

function ActionsCell({ row }: Readonly<{ row: { original: DraftSummary } }>) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const publishDraft = usePublishDraft()
  const discardDraft = useDiscardDraft()
  const [showDiscard, setShowDiscard] = React.useState(false)
  const [showCompare, setShowCompare] = React.useState(false)
  const { seedSlug, id, title, hasPendingChanges } = row.original
  
  const { can } = usePermissions()
  const canUpdate = can('content:update', seedSlug)
  const canDelete = can('content:delete', seedSlug)
  const openEditor = () => navigate(`/content/${seedSlug}/${id}`, { state: { isDraftContext: true } })

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
            <MoreHorizontal className="h-4 w-4" />
            <span className="sr-only">{t("common.openMenu")}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={openEditor}>
            {t("drafts.actions.edit")}
          </DropdownMenuItem>
          {hasPendingChanges && (
            <DropdownMenuItem onClick={() => setShowCompare(true)}>
              {t("drafts.actions.compare")}
            </DropdownMenuItem>
          )}
          {canUpdate ? (
            <DropdownMenuItem
              onClick={async () => {
                try {
                  await publishDraft.mutateAsync({ slug: seedSlug, id })
                  toast.success(t("drafts.published"))
                } catch (error) {
                  if (isApiError(error) && (error.data as { type?: string } | null)?.type?.endsWith("draft-publish-conflict")) {
                    toast.error(t("drafts.conflict"))
                    setShowCompare(true)
                  } else if (isApiError(error) && error.status === 400 && error.data?.errors?.length) {
                    toast.error(t("drafts.incomplete", { count: error.data.errors.length }), {
                      action: { label: t("drafts.actions.edit"), onClick: openEditor },
                    })
                  } else {
                    toast.error(t("drafts.error"))
                  }
                }
              }}
            >
              {t("drafts.actions.publish")}
            </DropdownMenuItem>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <DropdownMenuItem disabled>
                    {t("drafts.actions.publish")}
                  </DropdownMenuItem>
                </span>
              </TooltipTrigger>
              <TooltipContent side="right">
                {t("drafts.missingPermission", { permission: "content:update" })}
              </TooltipContent>
            </Tooltip>
          )}
          {canDelete ? (
            <DropdownMenuItem
              className="text-status-danger-foreground"
              onClick={() => setShowDiscard(true)}
            >
              {t("drafts.actions.discard")}
            </DropdownMenuItem>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span>
                  <DropdownMenuItem disabled className="text-status-danger-foreground">
                    {t("drafts.actions.discard")}
                  </DropdownMenuItem>
                </span>
              </TooltipTrigger>
              <TooltipContent side="right">
                {t("drafts.missingPermission", { permission: "content:delete" })}
              </TooltipContent>
            </Tooltip>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {showCompare && (
        <DraftDiffSheet seedSlug={seedSlug} id={id} title={title} onClose={() => setShowCompare(false)} />
      )}

      <AlertDialog open={showDiscard} onOpenChange={setShowDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("drafts.actions.discard")}</AlertDialogTitle>
            <AlertDialogDescription>{t("drafts.discardConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.action.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                try {
                  await discardDraft.mutateAsync({ slug: seedSlug, id })
                  toast.success(t("drafts.discarded"))
                } catch {
                  toast.error(t("drafts.error"))
                } finally {
                  setShowDiscard(false)
                }
              }}
            >
              {t("drafts.actions.discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export function DraftsListPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const dateFnsLocale = dateFnsLocaleFor(i18n.language)
  const { can } = usePermissions()

  const { data, isLoading, isError, refetch } = useGlobalDrafts()
  const { data: seeds } = useSchema()

  const [tableSearch, setTableSearch] = React.useState("")
  const [sorting, setSorting] = React.useState<SortingState>([])
  const [toolbarFilters, setToolbarFilters] = React.useState<ToolbarFiltersState>({})
  const [columnVisibility, setColumnVisibility] = React.useState<VisibilityState>({})
  const [seedPickerOpen, setSeedPickerOpen] = React.useState(false)

  const draftSeeds = React.useMemo(
    () => (seeds ?? []).filter((s) => s.allowDrafts),
    [seeds]
  )


  const virtualSeed = React.useMemo<Seed>(() => ({
    slug: "__drafts__",
    label: t("drafts.title"),
    labelPlural: t("drafts.title"),
    branches: [
      {
        id: "br_01",
        alias: "seedLabel",
        label: t("drafts.columns.seed"),
        type: "text",
        policies: { sort: true, filter: true },
      },
      {
        id: "br_02",
        alias: "title",
        label: t("drafts.columns.name"),
        type: "text",
        policies: { sort: true, filter: true },
      },
      {
        id: "br_03",
        alias: "updatedAt",
        label: t("drafts.columns.updatedAt"),
        type: "date",
        format: "date",
        policies: { sort: true, filter: true },
      },
      {
        id: "br_04",
        alias: "lastModifiedBy",
        label: t("drafts.columns.user"),
        type: "text",
        policies: { sort: true, filter: true },
      },
    ],
    displayNameAlias: "title",
  }), [t])

  const views = React.useMemo<UserViewInstance[]>(() => [{
    id: "table",
    label: t("content.list.table"),
    type: "table",
    enabledTools: ["filter", "sort", "search", "settings", "create"],
    settings: DEFAULT_VIEW_SETTINGS,
    conditionalFormats: [],
  }], [t])

  const handleCreate = React.useCallback(() => {
    if (draftSeeds.length === 1) {
      void navigate(`/content/${draftSeeds[0].slug}/create`, {
        state: { isDraftContext: true, defaultValues: { status: "draft" } },
      })
    } else {
      setSeedPickerOpen(true)
    }
  }, [draftSeeds, navigate])

  const filteredData = React.useMemo<DraftSummary[]>(() => {
    let rows = data ?? []

    if (tableSearch.trim()) {
      const q = tableSearch.trim().toLowerCase()
      rows = rows.filter(
        (d) =>
          d.title.toLowerCase().includes(q) ||
          d.seedLabel.toLowerCase().includes(q) ||
          (d.lastModifiedBy.name ?? "").toLowerCase().includes(q) ||
          d.lastModifiedBy.email.toLowerCase().includes(q)
      )
    }

    for (const [columnId, group] of Object.entries(toolbarFilters)) {
      if (!group.conditions.length) continue
      rows = rows.filter((d) => {
        const value = getDraftFieldValue(d, columnId)
        return matchesFilterGroupStrict(value, group)
      })
    }

    if (sorting.length > 0) {
      const { id, desc } = sorting[0]
      rows = [...rows].sort((a, b) => {
        const av = getDraftFieldValue(a, id)
        const bv = getDraftFieldValue(b, id)
        const cmp =
          typeof av === "number" && typeof bv === "number"
            ? av - bv
            : compareText(String(av as string | undefined ?? ""), String(bv as string | undefined ?? ""))
        return desc ? -cmp : cmp
      })
    }

    return rows
  }, [data, tableSearch, toolbarFilters, sorting, i18n.language])

  const hasActiveFilters = Boolean(tableSearch.trim()) || Object.keys(toolbarFilters).length > 0
  const isEmptyDrafts = !isLoading && !hasActiveFilters && (data ?? []).length === 0

  const columns = React.useMemo<ColumnDef<DraftSummary>[]>(() => [
    {
      id: "seedLabel",
      header: t("drafts.columns.seed"),
      cell: SeedLabelCell,
    },
    {
      id: "title",
      header: t("drafts.columns.name"),
      cell: TitleCell,
    },
    {
      id: "updatedAt",
      header: t("drafts.columns.updatedAt"),
      cell: ({ row }) =>
        formatDistanceToNow(new Date(row.original.updatedAt * 1000), {
          addSuffix: true,
          locale: dateFnsLocale,
        }),
    },
    {
      id: "lastModifiedBy",
      header: t("drafts.columns.user"),
      cell: LastModifiedByCell,
    },
    {
      id: "actions",
      header: "",
      cell: ActionsCell,
    },
  ], [t, dateFnsLocale])

  const singleSort = sorting[0]

  return (
    <>
      <AppShell>
        <PageBody>
          <PageHeader className="mb-6" title={t("drafts.title")} description={t("drafts.subtitle")} />

          <ContentToolbar
            seed={virtualSeed}
            views={views}
            activeViewId="table"
            onChangeView={() => void 0}
            onCreate={handleCreate}
            searchValue={tableSearch}
            onSearchChange={setTableSearch}
            sortState={{
              columnId: singleSort?.id ?? null,
              desc: singleSort?.desc ?? false,
            }}
            onSortChange={(state) => {
              if (state.columnId) {
                setSorting([{ id: state.columnId, desc: state.desc }])
              } else {
                setSorting([])
              }
            }}
            filters={toolbarFilters}
            onFiltersChange={setToolbarFilters}
            columnVisibility={columnVisibility}
            onColumnVisibilityChange={setColumnVisibility}
          >
            {isError && (
              <div className="flex flex-col items-center gap-3 py-12 text-muted-foreground">
                <p>{t("common.error")}</p>
                <Button variant="outline" size="sm" onClick={() => refetch()}>
                  {t("common.retry")}
                </Button>
              </div>
            )}

            {!isError && !isLoading && (
              <DataTable
                columns={columns}
                data={filteredData}
                manualSorting
                manualFiltering
                sorting={sorting}
                onSortingChange={setSorting}
                columnVisibility={columnVisibility}
                onColumnVisibilityChange={setColumnVisibility}
                globalFilter={tableSearch}
                onGlobalFilterChange={setTableSearch}
                emptyState={
                  isEmptyDrafts ? (
                    <SmallCta
                      svgPath={`${import.meta.env.BASE_URL}working.svg`}
                      title={t("drafts.empty")}
                      buttonText={t("drafts.actions.create")}
                      onButtonClick={handleCreate}
                    />
                  ) : (
                    <SmallCta
                      svgPath={`${import.meta.env.BASE_URL}noResult.svg`}
                      title={t("common.noResults")}
                    />
                  )
                }
              />
            )}

            {!isError && isLoading && (
              <div className="flex items-center justify-center py-12 text-muted-foreground">
                {t("common.loading")}
              </div>
            )}
          </ContentToolbar>
        </PageBody>
      </AppShell>

      <Dialog open={seedPickerOpen} onOpenChange={setSeedPickerOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>{t("drafts.selectType")}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1 pt-2">
            {draftSeeds.map((seed) => {
              const canCreate = can("content:create", seed.slug)
              return canCreate ? (
                <Button
                  key={seed.slug}
                  variant="ghost"
                  className="justify-start"
                  onClick={() => {
                    setSeedPickerOpen(false)
                    void navigate(`/content/${seed.slug}/create`, {
                      state: { isDraftContext: true, defaultValues: { status: "draft" } },
                    })
                  }}
                >
                  {seed.labelPlural ?? seed.label}
                </Button>
              ) : (
                <Tooltip key={seed.slug}>
                  <TooltipTrigger asChild>
                    <span className="inline-flex w-full">
                      <Button
                        variant="ghost"
                        className="justify-start w-full opacity-50 cursor-not-allowed"
                        disabled
                      >
                        {seed.labelPlural ?? seed.label}
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="right">
                    {t("drafts.missingPermission", { permission: "content:create" })}
                  </TooltipContent>
                </Tooltip>
              )
            })}
          </div>
        </DialogContent>
      </Dialog>

    </>
  )
}
