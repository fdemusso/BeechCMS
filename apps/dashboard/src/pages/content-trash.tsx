// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { useNavigate, useParams } from "react-router-dom"
import type { RowSelectionState } from "@tanstack/react-table"
import { toast } from "sonner"
import { ArrowLeft } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { AppShell, PageBody, PageHeader, PageShellLoading } from "@/features/navigation"
import { usePermissions } from "@/features/shared/hooks/use-permissions"
import { useActiveSeed } from "@/features/schema"
import { ContentDeleteDialog } from "@/features/content-delete-dialog"
import { blockingReferences, referenceLinks, relationInUseMessage, type ReferenceProblem } from "@/features/content-delete-dialog/relation-in-use"
import {
  ContentTrashView,
  useContentTrash,
  useRestoreContent,
  usePurgeContent,
  useBulkRestoreContent,
  useBulkPurgeContent,
} from "@/features/content-management"

const PAGE_SIZE = 25

export function ContentTrashPage() {
  const { slug } = useParams<{ slug: string }>()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { can } = usePermissions()
  const { seed, isLoading: isSeedLoading } = useActiveSeed(slug)

  const [page, setPage] = React.useState(1)
  const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({})
  const [purgeTarget, setPurgeTarget] = React.useState<string[] | null>(null)

  const trash = useContentTrash(slug, { page, limit: PAGE_SIZE })

  const restoreMutation = useRestoreContent(slug ?? "")
  const purgeMutation = usePurgeContent(slug ?? "")
  const bulkRestoreMutation = useBulkRestoreContent(slug ?? "")
  const bulkPurgeMutation = useBulkPurgeContent(slug ?? "")

  const isMutating =
    restoreMutation.isPending ||
    purgeMutation.isPending ||
    bulkRestoreMutation.isPending ||
    bulkPurgeMutation.isPending

  // One reading per data refresh, never a ticking clock — keeps the countdown pure.
  const nowSeconds = React.useMemo(() => Math.floor(Date.now() / 1000), [trash.dataUpdatedAt])

  const selectedIds = React.useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection]
  )

  const reportBulkResult = React.useCallback(
    (successMessageKey: string, result: { succeeded: string[]; failed: { id: string; problem?: ReferenceProblem }[] }) => {
      setRowSelection({})
      if (result.failed.length > 0) {
        const references = blockingReferences(result.failed.map((failure) => failure.problem ?? null))
        const [link] = referenceLinks(t, references)
        toast.error(t("content.trash.partialFailure", { count: result.failed.length }), {
          description: relationInUseMessage(t, references, "purge") ?? undefined,
          action: link ? { label: t("content.undoDelete.showReferences"), onClick: () => void navigate(link.to) } : undefined,
        })
      } else {
        toast.success(t(successMessageKey))
      }
    },
    [navigate, t]
  )

  const handleRestore = React.useCallback(
    (id: string) => {
      const originalSlug = trash.data?.items.find((item) => item.id === id)?.slug ?? null
      restoreMutation.mutate(
        { id },
        {
          onSuccess: (result) => {
            if (result.slug && result.slug !== originalSlug) {
              toast.success(t("content.trash.restoredRenamed", { slug: result.slug }))
            } else {
              toast.success(t("content.trash.restored"))
            }
          },
          onError: () => toast.error(t("content.trash.partialFailure", { count: 1 })),
        }
      )
    },
    [restoreMutation, trash.data, t]
  )

  const handleBulkRestore = React.useCallback(
    (ids: string[]) => {
      bulkRestoreMutation.mutate(
        { ids },
        { onSuccess: (result) => reportBulkResult("content.trash.restored", result) }
      )
    },
    [bulkRestoreMutation, reportBulkResult]
  )

  const handleBulkPurgeConfirm = React.useCallback(async () => {
    if (!purgeTarget) return
    if (purgeTarget.length === 1) {
      await purgeMutation.mutateAsync({ id: purgeTarget[0] })
      setRowSelection({})
      toast.success(t("content.trash.purged"))
    } else {
      const result = await bulkPurgeMutation.mutateAsync({ ids: purgeTarget })
      reportBulkResult("content.trash.purged", result)
    }
  }, [purgeTarget, purgeMutation, bulkPurgeMutation, reportBulkResult, t])

  if (seed === null && !isSeedLoading) {
    return (
      <AppShell>
        <div className="flex flex-1 flex-col gap-4 p-4">
          <div className="content-area-inner">
            <div className="rounded-lg border border-destructive bg-destructive/10 p-4">
              <h2 className="font-heading text-xl font-bold text-status-danger-foreground">{t("common.error")}</h2>
              <p className="text-sm text-status-danger-foreground/90">{t("content.list.seedNotFound", { slug })}</p>
            </div>
          </div>
        </div>
      </AppShell>
    )
  }

  if (isSeedLoading || !seed) {
    return <PageShellLoading message={t("common.loading")} />
  }

  return (
    <>
      <AppShell>
        <PageBody innerClassName="flex flex-1 flex-col gap-4 min-h-0">
          <div className="mb-2 flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate(`/content/${slug}`)}>
              <ArrowLeft className="size-4" />
              {t("content.trash.back")}
            </Button>
          </div>
          <PageHeader title={t("content.trash.title", { type: seed.labelPlural ?? seed.label })} />

          <ContentTrashView
            seed={seed}
            data={trash.data?.items ?? []}
            nowSeconds={nowSeconds}
            retentionDays={trash.data?.retentionDays}
            rowSelection={rowSelection}
            onRowSelectionChange={setRowSelection}
            selectedIds={selectedIds}
            pageIndex={page - 1}
            onPageIndexChange={(i) => setPage(i + 1)}
            pageSize={PAGE_SIZE}
            pageCount={Math.ceil((trash.data?.total ?? 0) / PAGE_SIZE)}
            totalRows={trash.data?.total ?? 0}
            canRestore={can("content:update", seed.slug)}
            canPurge={can("content:delete", seed.slug)}
            isMutating={isMutating}
            onRestore={handleRestore}
            onPurge={(id) => setPurgeTarget([id])}
            onBulkRestore={handleBulkRestore}
            onBulkPurge={(ids) => setPurgeTarget(ids)}
          />
        </PageBody>
      </AppShell>

      <ContentDeleteDialog
        open={purgeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPurgeTarget(null)
        }}
        seed={seed}
        entryIds={purgeTarget}
        mode="purge"
        onConfirm={handleBulkPurgeConfirm}
      />
    </>
  )
}
