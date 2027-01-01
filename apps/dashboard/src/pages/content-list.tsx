// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import { Trash2 } from "@/components/icons"
import { usePermissions } from "@/features/shared/hooks/use-permissions"
import { Button } from "@/components/ui/button"
import { REFERENCES_PARAM } from "@/lib/references-param"

import { AppShell, PageBody, PageHeader, PageShellLoading } from "@/features/navigation"
import { useActiveSeed } from "@/features/schema"
import { resolveAuthorizedViews, type ContentView, type DashboardView } from "@beechcms/core"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DEFAULT_ENABLED_TOOLS, DEFAULT_VIEW_SETTINGS, ToolbarStrip, ViewSwitcher, type UserViewInstance } from "@/features/content-toolbar"
import { viewRegistry } from "./view-registry"
import {
  resolveActiveViewId,
  useContentViews,
  useCreateContentView,
  useDeleteContentView,
  useReorderContentViews,
  useUpdateContentView,
  viewProblemType,
  ViewEmptyState,
} from "@/features/content-views"
import { ContentViewWorkspace } from "./content-view-workspace"
import { getStoredActiveView, setStoredActiveView } from "./active-view-storage"

const EMPTY_VIEWS: ContentView[] = []

export function ContentListPage() {
  const { slug } = useParams<{ slug: string; id?: string }>()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { can } = usePermissions()
  const [searchParams] = useSearchParams()

  // Fetch the seed reactively
  const { seed, isLoading: isSeedLoading } = useActiveSeed(slug)

  const requestedViewId = searchParams.get("view")
  const viewsQuery = useContentViews(seed ? slug : undefined)
  const views = viewsQuery.data ?? EMPTY_VIEWS
  const createView = useCreateContentView(slug ?? "")
  const updateView = useUpdateContentView(slug ?? "")
  const deleteView = useDeleteContentView(slug ?? "")
  const reorderViews = useReorderContentViews(slug ?? "")
  const canManageViews = can("content:update", slug ?? "")

  const [selectedViewId, setSelectedViewId] = React.useState<string | null>(null)
  const [viewPendingDelete, setViewPendingDelete] = React.useState<ContentView | null>(null)
  const [emptyStateType, setEmptyStateType] = React.useState<DashboardView | null>(null)

  const activeViewId = React.useMemo(
    () => resolveActiveViewId(views, [selectedViewId, requestedViewId, getStoredActiveView(slug)]),
    [views, selectedViewId, requestedViewId, slug]
  )
  const activeView = views.find((view) => view.id === activeViewId)

  const handleChangeView = React.useCallback(
    (viewId: string) => {
      setSelectedViewId(viewId)
      setStoredActiveView(slug, viewId)
      setEmptyStateType(null)
    },
    [slug]
  )
  const handleReorderViews = React.useCallback(
    (ids: string[]) => reorderViews.mutate(ids),
    [reorderViews]
  )

  const typeLabel = React.useCallback(
    (type: DashboardView) => t(viewRegistry.get(type)?.labelKey ?? type),
    [t]
  )
  const switcherViews = React.useMemo<UserViewInstance[]>(
    () =>
      views.map((view) => ({
        id: view.id,
        label: view.title ?? typeLabel(view.type),
        type: view.type,
        enabledTools: viewRegistry.get(view.type)?.enabledTools ?? DEFAULT_ENABLED_TOOLS,
        settings: viewRegistry.get(view.type)?.settings ?? DEFAULT_VIEW_SETTINGS,
      })),
    [views, typeLabel]
  )
  const creatableViewTypes = React.useMemo(
    () => (seed && canManageViews ? resolveAuthorizedViews(seed) : []),
    [seed, canManageViews]
  )
  const tableViewCount = views.filter((view) => view.type === "table").length

  const handleCreateView = React.useCallback(
    (type: DashboardView) =>
      createView.mutate(
        { type },
        {
          onSuccess: (created) => handleChangeView(created.id),
          onError: () => toast.error(t("content.views.errors.createFailed")),
        }
      ),
    [createView, handleChangeView, t]
  )
  const handleRenameView = React.useCallback(
    (viewId: string, label: string) => updateView.mutate({ viewId, body: { title: label } }),
    [updateView]
  )
  const handleRequestDeleteView = React.useCallback(
    (viewId: string) => setViewPendingDelete(views.find((view) => view.id === viewId) ?? null),
    [views]
  )
  const handleConfirmDeleteView = React.useCallback(() => {
    if (!viewPendingDelete) return
    const wasActive = viewPendingDelete.id === activeViewId
    const isLastOfType = views.filter((view) => view.type === viewPendingDelete.type).length === 1
    const type = viewPendingDelete.type
    deleteView.mutate(viewPendingDelete.id, {
      onSuccess: () => {
        if (wasActive && isLastOfType && type !== "table") setEmptyStateType(type)
      },
      onError: (error) =>
        toast.error(
          viewProblemType(error) === "content-view-last-table"
            ? t("content.views.errors.lastTable")
            : t("content.views.errors.deleteFailed")
        ),
    })
    setViewPendingDelete(null)
  }, [deleteView, viewPendingDelete, activeViewId, views, t])

  // Show error if seed doesn't exist
  if (!seed && !isSeedLoading) {
    return (
      <AppShell>
        <div className="flex flex-1 flex-col gap-4 p-4">
          <div className="content-area-inner">
            <div className="rounded-lg border border-destructive bg-destructive/10 p-4">
              <h2 className="font-heading text-xl font-bold text-status-danger-foreground">
                {t("common.error")}
              </h2>
              <p className="text-sm text-status-danger-foreground/90">
                {t("content.list.seedNotFound", { slug })}
              </p>
            </div>
          </div>
        </div>
      </AppShell>
    )
  }

  // Loading skeleton while the seed is fetching. The views load below the header, so the title (the page's largest
  // paint) does not wait for them.
  if (isSeedLoading || !seed) {
    return <PageShellLoading message={t("common.loading")} />
  }

  return (
    <>
      <AppShell>
        <PageBody>
          <PageHeader
            className="mb-6"
            title={seed.labelPlural ?? seed.label}
            description={t("content.list.subtitle", { slug: seed.slug })}
            actions={
              <Button variant="outline" size="sm" onClick={() => navigate(`/content/${slug}/trash`)}>
                <Trash2 className="size-4" />
                {t("content.trash.open")}
              </Button>
            }
          />

          {viewsQuery.isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">{t("common.loading")}</div>
          ) : viewsQuery.isError || (!activeView && !emptyStateType) ? (
            <div className="rounded-lg border border-destructive bg-destructive/10 p-4">
              <p className="text-sm text-status-danger-foreground">{t("content.views.errors.loadFailed")}</p>
            </div>
          ) : emptyStateType ? (
            <>
              <ToolbarStrip>
                <ViewSwitcher
                  views={switcherViews}
                  activeViewId={null}
                  onChangeView={handleChangeView}
                  onCreateView={canManageViews ? handleCreateView : undefined}
                  creatableViewTypes={creatableViewTypes}
                  onReorderViews={canManageViews ? handleReorderViews : undefined}
                  onDeleteView={canManageViews ? handleRequestDeleteView : undefined}
                />
              </ToolbarStrip>
              <ViewEmptyState
                typeLabel={typeLabel(emptyStateType)}
                onCreate={canManageViews ? () => handleCreateView(emptyStateType) : undefined}
              />
            </>
          ) : (
            <ContentViewWorkspace
              // The prefilter is read on mount: a link from this list to itself must start a new one.
              key={`${activeView!.id}:${searchParams.get(REFERENCES_PARAM) ?? ""}`}
              seed={seed}
              slug={slug!}
              view={activeView!}
              switcherViews={switcherViews}
              creatableViewTypes={creatableViewTypes}
              canManageViews={canManageViews}
              canDeleteView={canManageViews && !(activeView!.type === "table" && tableViewCount <= 1)}
              onChangeView={handleChangeView}
              onCreateView={canManageViews ? handleCreateView : undefined}
              onRenameView={canManageViews ? handleRenameView : undefined}
              onDeleteView={canManageViews ? handleRequestDeleteView : undefined}
              onReorderViews={canManageViews ? handleReorderViews : undefined}
            />
          )}
        </PageBody>
      </AppShell>

      <ConfirmDialog
        open={viewPendingDelete !== null}
        onOpenChange={(open) => { if (!open) setViewPendingDelete(null) }}
        title={t("content.views.deleteConfirm.title")}
        description={t("content.views.deleteConfirm.description", {
          label: viewPendingDelete ? (viewPendingDelete.title ?? typeLabel(viewPendingDelete.type)) : "",
        })}
        confirmVariant="destructive"
        onConfirm={handleConfirmDeleteView}
      />
    </>
  )
}
