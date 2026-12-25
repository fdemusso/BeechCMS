// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import { isSearchSupported, type ContentView, type DashboardView, type Seed } from "@beechcms/core"
import { useSchema } from "@/features/shared/hooks/use-schema"
import type { ViewColumnActions, ViewEntryActions, ViewEntrySavedInfo } from "@/features/shared"
import { usePermissions } from "@/features/shared/hooks/use-permissions"
import {
  ContentToolbar,
  buildConditionalRule,
  buildFilterableColumns,
  getGroupableColumns,
  isFormattableColumn,
  type ConditionalRuleEditRequest,
  type NewEntryTemplateItem,
  type NewEntryTemplateMenu,
  type UserViewInstance,
} from "@/features/content-toolbar"
import { useContentListQuery, useContentListModals, ContentListModals } from "@/features/content-management"
import { toContentViewConfig, toViewToolbarState, useViewConfigAutosave, useViewLayoutState } from "@/features/content-views"
import { FOLDER_PARAM, folderCreateDefaults } from "@/features/content-gallery"
import {
  useApplyEntryTemplate,
  useDeleteEntryTemplate,
  useEntryTemplate,
  useEntryTemplateEditorRoute,
  useEntryTemplates,
  useSaveEntryTemplate,
} from "@/features/entry-templates"
import { EntryEditorDialog, type EntryDialogTemplateMode } from "@/features/entry-editor"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { ExportDialog } from "@/features/content-transfer"
import { compileElementFormatter, type ConditionalFormatRule } from "@/lib/conditional-format"
import { viewRegistry } from "./view-registry"

/** The content list API caps one request at 100 rows. */
const GROUPED_FETCH_LIMIT = 100

/** Stable identity of "no values yet" for a new template; the dialog's init tracks it. */
const NO_TEMPLATE_VALUES: Record<string, unknown> = {}

export interface ContentViewWorkspaceProps {
  seed: Seed
  slug: string
  /** The active instance. Read once, at mount. */
  view: ContentView
  /** Every visible instance, labelled, in tab order. */
  switcherViews: UserViewInstance[]
  creatableViewTypes: readonly DashboardView[]
  /** content:update on this seed: autosave and view management. */
  canManageViews: boolean
  canDeleteView: boolean
  onChangeView: (viewId: string) => void
  onCreateView?: (type: DashboardView) => void
  onRenameView?: (viewId: string, label: string) => void
  onDeleteView?: (viewId: string) => void
  /** Present only for users who may reorder views. */
  onReorderViews?: (orderedIds: string[]) => void
}

export function ContentViewWorkspace({ seed, slug, view, switcherViews, creatableViewTypes, canManageViews, canDeleteView, onChangeView, onCreateView, onRenameView, onDeleteView, onReorderViews }: ContentViewWorkspaceProps) {
  const { t } = useTranslation()
  const { can } = usePermissions()
  const [initial] = React.useState(() => toViewToolbarState(view.config, seed))

  const modals = useContentListModals(slug)

  // The API searches the display name; a relation display name needs its target seed to be searchable.
  const { data: seeds } = useSchema()
  const searchDisabled = React.useMemo(
    () => !isSearchSupported(seed, (targetSlug) => seeds?.find((s) => s.slug === targetSlug)),
    [seed, seeds]
  )

  const [exportDialogOpen, setExportDialogOpen] = React.useState(false)

  const layout = useViewLayoutState(initial, seed)
  const query = useContentListQuery(slug, seed, {
    filters: initial.filters,
    sort: initial.sort,
    pageSize: initial.pageSize,
    // A grouped table groups client-side: it needs all the rows, not just the current page.
    fetchAllLimit: view.type === "table" && layout.groupBy ? GROUPED_FETCH_LIMIT : undefined,
  })

  const config = React.useMemo(
    () =>
      toContentViewConfig(
        {
          filters: query.persistableFilters,
          sort: query.singleSort ? { id: query.singleSort.id, desc: query.singleSort.desc } : null,
          groupBy: layout.groupBy,
          dateGroupPrecision: layout.dateGroupPrecision,
          columnVisibility: layout.columnVisibility,
          columnOrder: layout.columnOrder,
          density: layout.density,
          pageSize: query.pageSize,
          conditionalFormats: layout.conditionalFormats,
          kanban: layout.kanban,
          card: layout.card,
          folders: layout.folders,
        },
        seed,
        view.type
      ),
    [query.persistableFilters, query.singleSort, query.pageSize, layout.groupBy, layout.dateGroupPrecision,
     layout.columnVisibility, layout.columnOrder, layout.density, layout.conditionalFormats, layout.kanban, layout.card, layout.folders, seed, view.type]
  )
  const { isSaving } = useViewConfigAutosave({ slug, viewId: view.id, config, enabled: canManageViews })

  const toolbarViews = React.useMemo(
    () => switcherViews.map((v) => (v.id === view.id ? { ...v, conditionalFormats: layout.conditionalFormats } : v)),
    [switcherViews, view.id, layout.conditionalFormats]
  )
  const handleConditionalFormatsChange = React.useCallback(
    (_viewId: string, next: ConditionalFormatRule[]) => layout.setConditionalFormats(next),
    [layout.setConditionalFormats]
  )
  const formatElement = React.useMemo(
    () => compileElementFormatter(layout.conditionalFormats),
    [layout.conditionalFormats]
  )

  const definition = viewRegistry.get(view.type)

  const [ruleEditRequest, setRuleEditRequest] = React.useState<ConditionalRuleEditRequest>()
  const columnActions = React.useMemo<ViewColumnActions>(() => {
    const statusLabel = t("content.table.status")
    const groupableIds = new Set(getGroupableColumns(seed, query.effectiveStatusOptions, statusLabel).map((c) => c.columnId))
    const formattable = buildFilterableColumns(seed, query.effectiveStatusOptions).filter(isFormattableColumn)
    return {
      canGroupBy: (columnId) => groupableIds.has(columnId),
      canFormat: (columnId) => formattable.some((c) => c.columnId === columnId),
      addConditionalRule: (columnId) => {
        const col = formattable.find((c) => c.columnId === columnId)
        if (!col) return
        const rule = buildConditionalRule(col, layout.conditionalFormats.length)
        layout.setConditionalFormats((prev) => [...prev, rule])
        setRuleEditRequest((prev) => ({ ruleId: rule.id, nonce: (prev?.nonce ?? 0) + 1 }))
      },
    }
  }, [seed, query.effectiveStatusOptions, layout.conditionalFormats.length, layout.setConditionalFormats, t])

  // Gallery con cartella aperta: "Nuovo" precompila il campo "Raggruppa per" con il valore della cartella.
  const [searchParams] = useSearchParams()
  const folderParam = searchParams.get(FOLDER_PARAM)
  const folderDefaults = React.useMemo(
    () => (view.type === "gallery" ? folderCreateDefaults(seed, query.data, layout.groupBy, folderParam) : undefined),
    [view.type, seed, query.data, layout.groupBy, folderParam]
  )
  const handleToolbarCreate = React.useCallback(() => {
    modals.handleCreate(folderDefaults)
  }, [folderDefaults, modals.handleCreate])

  const canReadTemplates = can("content:read", slug)
  const canUseTemplates = canReadTemplates && can("content:create", slug)
  const canManageTemplates = can("content:update", slug)
  const templates = useEntryTemplates(slug, { enabled: canUseTemplates })
  const applyTemplate = useApplyEntryTemplate(slug)
  const templateEditor = useEntryTemplateEditorRoute(slug)
  const editingTemplateId = templateEditor.target?.templateId
  const editedTemplate = useEntryTemplate(slug, editingTemplateId, { enabled: canManageTemplates })
  const saveTemplate = useSaveEntryTemplate(slug)
  const deleteTemplate = useDeleteEntryTemplate(slug)
  const [templatePendingDelete, setTemplatePendingDelete] = React.useState<NewEntryTemplateItem | null>(null)
  const handleApplyTemplate = React.useCallback(
    (templateId: string) => {
      if (applyTemplate.isPending) return
      applyTemplate.mutate(templateId, {
        onSuccess: (prefill) =>
          modals.handleCreatePrefilled({
            // Template values win over the folder default on the same alias.
            defaultValues: { ...folderDefaults, ...prefill.values },
            fieldErrors: prefill.issues,
          }),
      })
    },
    [applyTemplate, folderDefaults, modals.handleCreatePrefilled]
  )
  const templateMenu = React.useMemo<NewEntryTemplateMenu | undefined>(
    () =>
      canReadTemplates
        ? {
            templates: templates.data?.map(({ id, name }) => ({ id, name })),
            isError: templates.isError,
            canManage: canManageTemplates,
            onApply: handleApplyTemplate,
            onNewTemplate: templateEditor.openNew,
            onEdit: templateEditor.openEdit,
            onDelete: (id) =>
              setTemplatePendingDelete(templates.data?.find((template) => template.id === id) ?? null),
          }
        : undefined,
    [
      canReadTemplates,
      templates.data,
      templates.isError,
      canManageTemplates,
      handleApplyTemplate,
      templateEditor.openNew,
      templateEditor.openEdit,
    ]
  )
  const templateMode = React.useMemo<EntryDialogTemplateMode | undefined>(
    () =>
      templateEditor.target
        ? {
            name: editedTemplate.data?.name ?? "",
            values: editingTemplateId ? editedTemplate.data?.values : NO_TEMPLATE_VALUES,
            isExisting: editingTemplateId !== undefined,
            // The server's read+create rule: without it confidential values are neither shown nor sent.
            showsConfidential: canUseTemplates,
            onSubmit: (submission) => saveTemplate.save({ templateId: editingTemplateId, ...submission }),
          }
        : undefined,
    [templateEditor.target, editedTemplate.data, editingTemplateId, canUseTemplates, saveTemplate.save]
  )
  const { isError: templateLoadFailed } = editedTemplate
  const { close: closeTemplateEditor } = templateEditor
  React.useEffect(() => {
    if (!templateLoadFailed) return
    toast.error(t("entryTemplates.editor.loadFailed"))
    closeTemplateEditor()
  }, [templateLoadFailed, closeTemplateEditor, t])
  const [configDialogOpen, setConfigDialogOpen] = React.useState(false)

  const savedListenersRef = React.useRef(new Set<(info: ViewEntrySavedInfo) => void>())
  const subscribeSaved = React.useCallback((listener: (info: ViewEntrySavedInfo) => void) => {
    savedListenersRef.current.add(listener)
    return () => { savedListenersRef.current.delete(listener) }
  }, [])
  const handleSaved = React.useCallback((info: ViewEntrySavedInfo) => {
    for (const listener of savedListenersRef.current) listener(info)
  }, [])

  const entries = React.useMemo<ViewEntryActions>(
    () => ({
      handleEdit: modals.handleEdit,
      handleCreate: modals.handleCreate,
      handleDelete: modals.handleDelete,
      handleBulkDelete: modals.handleBulkDelete,
      handleBulkEdit: modals.handleBulkEdit,
      rowSelection: modals.rowSelection,
      setRowSelection: modals.setRowSelection,
      selectedIds: modals.selectedIds,
      subscribeSaved,
    }),
    [modals.handleEdit, modals.handleCreate, modals.handleDelete, modals.handleBulkDelete, modals.handleBulkEdit,
     modals.rowSelection, modals.setRowSelection, modals.selectedIds, subscribeSaved]
  )

  // Names for the bulk edit dialog; a selected entry outside the loaded page keeps its id.
  const entryLabels = React.useMemo(
    () =>
      Object.fromEntries(
        query.data.flatMap((row) => {
          // The list query already resolves localized values to one language.
          const label = row.data[seed.displayNameAlias]
          return typeof label === "string" && label ? [[row.id, label]] : []
        })
      ),
    [query.data, seed.displayNameAlias]
  )

  const SettingsSection = definition?.SettingsSection
  const renderSettingsSection = SettingsSection
    ? ({ close }: { close: () => void }) => (
        <SettingsSection seed={seed} layout={layout} onClose={close} onOpenConfigDialog={() => setConfigDialogOpen(true)} />
      )
    : undefined

  return (
    <>
      <ContentToolbar
        seed={seed}
        views={toolbarViews}
        activeViewId={view.id}
        onChangeView={onChangeView}
        onCreateView={onCreateView}
        creatableViewTypes={creatableViewTypes}
        onReorderViews={onReorderViews}
        onRenameView={onRenameView}
        onDeleteView={onDeleteView}
        canDeleteView={canDeleteView}
        onConditionalFormatsChange={handleConditionalFormatsChange}
        conditionalRuleEditRequest={ruleEditRequest}
        onCreate={handleToolbarCreate}
        templateMenu={templateMenu}
        searchValue={query.tableSearch}
        onSearchChange={query.setTableSearch}
        searchDisabled={searchDisabled}
        sortState={{
          columnId: query.singleSort?.id ?? null,
          desc: query.singleSort?.desc ?? true,
        }}
        onSortChange={query.handleToolbarSortChange}
        filters={query.toolbarFilters}
        onFiltersChange={query.setToolbarFilters}
        availableTagsByColumnId={query.availableTagsByColumnId}
        availableStatusOptions={query.effectiveStatusOptions}
        pageSize={query.pageSize}
        onPageSizeChange={query.handlePageSizeChange}
        columnVisibility={layout.columnVisibility}
        onColumnVisibilityChange={layout.setColumnVisibility}
        groupBy={layout.groupBy}
        onGroupByChange={layout.setGroupBy}
        dateGroupPrecision={layout.dateGroupPrecision}
        onDateGroupPrecisionChange={layout.setDateGroupPrecision}
        onOpenAutomation={() => modals.setAutomationPanelOpen(true)}
        isAutomationActive={modals.automationPanelOpen}
        density={layout.density}
        onDensityChange={layout.setDensity}
        renderSettingsSection={renderSettingsSection}
        onOpenCardConfig={() => setConfigDialogOpen(true)}
        onOpenExport={() => setExportDialogOpen(true)}
        onOpenImport={() => modals.setImportWizardOpen(true)}
      >
        {query.error ? (
          <div className="rounded-lg border border-destructive bg-destructive/10 p-4">
            <p className="text-sm text-status-danger-foreground">{query.error}</p>
          </div>
        ) : definition ? (
          <definition.Renderer
            seed={seed}
            slug={slug}
            viewId={view.id}
            query={query}
            layout={layout}
            formatElement={formatElement}
            entries={entries}
            columnActions={columnActions}
            isSaving={isSaving}
            configDialog={{ open: configDialogOpen, onOpenChange: setConfigDialogOpen }}
          />
        ) : (
          <div className="rounded-lg border border-destructive bg-destructive/10 p-4">
            <p className="text-sm text-status-danger-foreground">{t("content.views.errors.loadFailed")}</p>
          </div>
        )}
      </ContentToolbar>

      <ExportDialog
        open={exportDialogOpen}
        onOpenChange={setExportDialogOpen}
        seed={seed}
        search={query.debouncedSearch.trim() || undefined}
        filters={query.toolbarFilters}
      />

      <ContentListModals
        seed={seed}
        slug={slug}
        deleteDialogOpen={modals.deleteDialogOpen}
        onOpenChangeDelete={modals.setDeleteDialogOpen}
        entryIdsToDelete={modals.entryIdsToDelete}
        onConfirmDelete={modals.handleConfirmDelete}
        bulkEditOpen={modals.bulkEditOpen}
        onOpenChangeBulkEdit={(open) => {
          modals.setBulkEditOpen(open)
          if (!open) modals.setRowSelection({})
        }}
        selectedIds={modals.selectedIds}
        entryLabels={entryLabels}
        automationPanelOpen={modals.automationPanelOpen}
        onOpenChangeAutomation={modals.setAutomationPanelOpen}
        target={modals.target}
        dialogOpen={modals.dialogOpen}
        onCloseEntryEditor={modals.handleDialogClose}
        createDefaults={modals.createDefaults}
        createFieldErrors={modals.createFieldErrors}
        readonly={!can("content:update", modals.target?.schemaSlug ?? "")}
        onSaved={handleSaved}
        importWizardOpen={modals.importWizardOpen}
        onOpenChangeImportWizard={modals.setImportWizardOpen}
      />
      {templateMode && canManageTemplates && (
        <EntryEditorDialog
          schemaSlug={slug}
          entryId={undefined}
          isDraftContext={false}
          open={templateEditor.open}
          onClose={templateEditor.close}
          templateMode={templateMode}
        />
      )}
      <ConfirmDialog
        open={templatePendingDelete !== null}
        onOpenChange={(open) => { if (!open) setTemplatePendingDelete(null) }}
        title={t("entryTemplates.delete.confirmTitle")}
        description={t("entryTemplates.delete.confirmDescription", { name: templatePendingDelete?.name ?? "" })}
        confirmVariant="destructive"
        onConfirm={() => {
          if (!templatePendingDelete) return
          deleteTemplate.mutate(templatePendingDelete.id)
          setTemplatePendingDelete(null)
        }}
      />
    </>
  )
}
