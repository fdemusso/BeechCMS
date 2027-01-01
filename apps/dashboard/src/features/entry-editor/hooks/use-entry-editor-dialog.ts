// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/* eslint-disable react-hooks/set-state-in-effect */

import * as React from "react"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import {
  generateDefaultLayout,
  isLocalizedBranch,
  type Branch,
  type FormLayout,
} from "@beechcms/core"
import {
  useContentEntry,
  useSaveContent,
  useDraftEntry,
  useSaveDraft,
  usePublishDraft,
  useDiscardDraft,
  useDeleteWithUndo,
} from "@/features/content-management"
import { useActiveSeed } from "@/features/shared"
import { usePermissions } from "@/features/shared/hooks/use-permissions"
import { usePendingValues } from "@/components/fields/hooks/use-pending-values"
import type { RendererBranchMap, RendererLocalization } from "../renderer/layout-renderer"
import type { LocaleSwitcherProps } from "../renderer/locale-switcher"
import type { TemplateNameFieldProps } from "../renderer/template-name-field"
import { foldFieldErrors, markTouched, touchedLocalesOf, type ApiFieldError, type TouchedLocales } from "../lib/localized-form"
import { localeValue, withLocaleValue } from "@/lib/localized-value"
import { submitLabelKey, titleKey } from "../lib/editor-labels"
import {
  buildDraftPayload,
  buildEntryPayload,
  createInitialFormData,
  editorBranches,
  findInvalidJsonLabel,
  getInitialStatus,
  newEntrySlug,
  type EntryForm,
} from "../lib/entry-payload"
import { draftFailure, isDraftNotFound, liveSaveFailure } from "../lib/save-failure"
import {
  draftVersion,
  formFromServer,
  isFormOpen,
  newFormStep,
  resolveDraft,
  shouldLoadServerValues,
  type LoadedForm,
  type ServerDraft,
  type ServerEntry,
} from "../lib/form-sync"
import { useUnsavedChangesGuard } from "./use-unsaved-changes-guard"
import { useEntryLocalization } from "./use-entry-localization"
import { useEntryPageActions } from "./use-entry-page-actions"
import { pickTemplateValues, templateModeBranches, type EntryDialogTemplateMode } from "../lib/template-values"
import type { SchemaFormCapabilities, SchemaFormViewModel } from "../renderer/schema-form-view-model"

export interface UseEntryEditorDialogProps {
  schemaSlug: string
  entryId: string | undefined
  isDraftContext: boolean
  onClose: () => void
  readonly?: boolean
  onSaved?: (info: { entryId?: string; data: Record<string, unknown>; isCreate: boolean }) => void
  /** Pre-seed values for CREATE mode (e.g. kanban column axis value). Ignored in edit mode. */
  defaultValues?: Record<string, unknown>
  /** Field errors shown when CREATE mode opens (values the server could not pre-fill). Ignored in edit mode. */
  initialFieldErrors?: readonly ApiFieldError[]
  /** Edits an entry template instead of an entry; see {@link EntryDialogTemplateMode}. Callers pass no `entryId`. */
  templateMode?: EntryDialogTemplateMode
  /** While true the editor publishes its actions to the command palette. Omitted: never published. */
  open?: boolean
}

/** The shell's view model, with the data of the controls the dialog renders into the shell's slots. */
export interface EntryEditorViewModel extends Omit<SchemaFormViewModel, "headerSlot" | "formLeadSlot"> {
  /** Absent when there is only one content language, or nothing localized. */
  localeSwitcher: LocaleSwitcherProps | undefined
  /** Set in template mode. */
  templateNameField: TemplateNameFieldProps | undefined
}

export function useEntryEditorDialog({
  schemaSlug,
  entryId,
  isDraftContext,
  onClose,
  readonly,
  onSaved,
  defaultValues,
  initialFieldErrors,
  templateMode,
  open,
}: UseEntryEditorDialogProps): EntryEditorViewModel {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const isCreate = !entryId
  const isTemplateMode = templateMode !== undefined

  const { seed, isLoading: isSeedLoading } = useActiveSeed(schemaSlug)

  const {
    data: entryData,
    isLoading: isLoadingEntry,
    error: errorEntryQuery,
    refetch: refetchEntry,
  } = useContentEntry(schemaSlug, entryId)

  const { mutateAsync: saveContent, isPending: isSaving } = useSaveContent()
  const { deleteWithUndo, isDeleting } = useDeleteWithUndo()

  const hasPendingDraftNotice = !isCreate && entryData?.has_pending_draft === true

  const effectiveDraftContext = isDraftContext && !isCreate && !!seed?.allowDrafts

  const [showDiscardConfirm, setShowDiscardConfirm] = React.useState(false)

  const {
    data: draftData,
    error: draftError,
    isPending: isDraftPending,
    isFetching: isDraftFetching,
    refetch: refetchDraft,
  } = useDraftEntry(
    (hasPendingDraftNotice || effectiveDraftContext) ? schemaSlug : undefined,
    (hasPendingDraftNotice || effectiveDraftContext) ? entryId : undefined
  )

  const { mutateAsync: saveDraft, isPending: isSavingDraft } = useSaveDraft()
  const { mutateAsync: publishDraft, isPending: isPublishing } = usePublishDraft()
  const { mutateAsync: discardDraft, isPending: isDiscarding } = useDiscardDraft()

  const [formData, setFormData] = React.useState<Record<string, unknown>>({})
  const [status, setStatus] = React.useState<string>(() =>
    getInitialStatus(defaultValues, isDraftContext)
  )
  const [slug, setSlug] = React.useState<string>("")
  const [isDirty, setIsDirty] = React.useState(false)
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({})
  const [hasRestrictedRefs, setHasRestrictedRefs] = React.useState(false)
  const [builderMode, setBuilderMode] = React.useState(false)
  const [isReadOnly, setIsReadOnly] = React.useState(readonly ?? false)
  const [templateName, setTemplateName] = React.useState("")
  const [templateNameError, setTemplateNameError] = React.useState<string | undefined>(undefined)
  const [templateAliases, setTemplateAliases] = React.useState<ReadonlySet<string>>(() => new Set())
  const [isSavingTemplate, setIsSavingTemplate] = React.useState(false)

  React.useEffect(() => {
    setIsReadOnly(readonly ?? false)
  }, [readonly])

  const { canGlobally } = usePermissions()
  const canEditLayoutFlag = canGlobally("manage_seeds")

  // A file still uploading is not in the form yet: a save now would leave it out.
  const { hasPending: hasPendingValues, report: reportPendingValue } = usePendingValues()

  const closeGuard = useUnsavedChangesGuard(isDirty)
  const { arm: armCloseGuard, release: releaseCloseGuard } = closeGuard

  const seedBranches = React.useMemo<readonly Branch[]>(() => seed?.branches ?? [], [seed])
  const templateShowsConfidential = templateMode?.showsConfidential
  const formBranches = React.useMemo<readonly Branch[]>(
    () =>
      templateShowsConfidential === undefined
        ? seedBranches
        : templateModeBranches(seedBranches, templateShowsConfidential),
    [seedBranches, templateShowsConfidential]
  )
  const localizedByAlias = React.useMemo(
    () => new Map(seedBranches.filter(isLocalizedBranch).map((branch) => [branch.alias, branch])),
    [seedBranches]
  )
  const { localeConfig, isLocaleConfigPending, activeLocale, fieldStates, viewFormData, localeSwitcher } =
    useEntryLocalization(seedBranches, formData)
  const [touchedLocales, setTouchedLocales] = React.useState<TouchedLocales>({})
  // The server values the form opened with: composites send only the languages that differ from them.
  const [openedValues, setOpenedValues] = React.useState<Record<string, unknown>>({})

  // Build branchById map keyed by branch.id
  const branchById = React.useMemo<RendererBranchMap>(() => {
    if (!seed) return Object.create(null)
    const map = Object.create(null)
    for (const b of formBranches) {
      map[b.id] = b
    }
    return map
  }, [seed, formBranches])

  // Resolve the layout: use seed.layout if present, otherwise generate default
  const layout = React.useMemo(() => {
    if (!seed) return null
    return (seed.layout as FormLayout | undefined) ?? generateDefaultLayout(seed)
  }, [seed])

  const handleInputChange = React.useCallback((alias: string, value: unknown) => {
    const localizedBranch = localizedByAlias.get(alias)
    if (localizedBranch && localeConfig && activeLocale) {
      setFormData((prev) => ({
        ...prev,
        [alias]: withLocaleValue(localizedBranch, prev[alias], activeLocale, value, localeConfig),
      }))
      setTouchedLocales((prev) => markTouched(prev, alias, activeLocale))
    } else {
      setFormData((prev) => ({ ...prev, [alias]: value }))
    }
    if (isTemplateMode) {
      setTemplateAliases((prev) => (prev.has(alias) ? prev : new Set(prev).add(alias)))
    }
    setIsDirty(true)
    armCloseGuard()
  }, [localizedByAlias, localeConfig, activeLocale, isTemplateMode, armCloseGuard])

  /** "Copy from default": writes the default-locale value into the active locale (a touched edit like any other). */
  const handleCopyFromDefault = React.useCallback((alias: string) => {
    const localizedBranch = localizedByAlias.get(alias)
    if (!localizedBranch || !localeConfig) return
    handleInputChange(alias, localeValue(localizedBranch, formData[alias], localeConfig.defaultLocale, localeConfig))
  }, [localizedByAlias, localeConfig, formData, handleInputChange])

  const goBack = React.useCallback(() => {
    if (effectiveDraftContext || (isDraftContext && isCreate)) {
      void navigate("/drafts")
    } else {
      onClose()
    }
  }, [effectiveDraftContext, isDraftContext, isCreate, navigate, onClose])

  // A dialog can be opened again while its host keeps it mounted: that is a new form, not the one left behind.
  const [dialog, setDialog] = React.useState({ open, reopened: 0 })
  if (dialog.open !== open) setDialog({ open, reopened: dialog.reopened + (open ? 1 : 0) })

  const openingValues = isTemplateMode ? templateMode.values : defaultValues
  const opening = {
    reopened: dialog.reopened,
    schemaSlug,
    entryId,
    draftContext: isCreate ? isDraftContext : effectiveDraftContext,
    values: isCreate ? openingValues : undefined,
    errors: isCreate ? initialFieldErrors : undefined,
  }
  const [loaded, setLoaded] = React.useState<LoadedForm | null>(null)

  const loadServerValues = (entry: ServerEntry, draft: ServerDraft | undefined) => {
    const form = formFromServer(entry, draft)
    setFormData(form.values)
    setOpenedValues(form.values)
    setStatus(form.status)
    setSlug(form.slug)
    setIsDirty(false)
    setTouchedLocales({})
    // They describe the values just replaced.
    setFieldErrors({})
    setLoaded({ opening, entry, draft })
  }

  /** Replaces the form, unsaved edits included, with what the server holds now: the save conflicts' way out. */
  const reload = async () => {
    const [live, draft] = await Promise.all([refetchEntry(), effectiveDraftContext ? refetchDraft() : undefined])
    if (!live?.data || live.isError || (draft?.isError && !isDraftNotFound(draft.error))) {
      toast.error(t("content.editor.save.error"))
      return
    }
    loadServerValues(live.data, draft?.isError ? undefined : draft?.data)
  }

  const showFieldErrors = (errors: readonly ApiFieldError[]) => {
    setFieldErrors(foldFieldErrors(errors, seedBranches))
    toast.error(t("content.editor.validation.error", { count: errors.length }))
  }

  const handleDraftError = (err: unknown) => {
    const failure = draftFailure(err)
    if (failure.kind === "invalid") {
      showFieldErrors(failure.errors)
    } else if (failure.kind === "conflict") {
      const discards = failure.recovery === "discard"
      toast.error(failure.detail || t("content.editor.updateConflict"), {
        action: {
          label: t(discards ? "content.editor.discardDraft.label" : "content.editor.reload"),
          onClick: () => {
            if (discards) setShowDiscardConfirm(true)
            else void reload()
          },
        },
      })
    } else {
      toast.error(failure.message ?? t("content.editor.save.error"))
    }
  }

  const handleDiscardDraft = async () => {
    if (!schemaSlug || !entryId) return
    try {
      await discardDraft({ slug: schemaSlug, id: entryId })
      toast.success(t("content.editor.draftDiscard.success"))
      if (effectiveDraftContext) {
        releaseCloseGuard()
        goBack()
      } else if (closeGuard.requestClose()) {
        // The live form stays as it was edited: closing it with changes still asks.
        goBack()
      }
    } catch {
      toast.error(t("content.editor.save.error"))
    } finally {
      setShowDiscardConfirm(false)
    }
  }

  const resolvedDraft = resolveDraft({
    draftContext: effectiveDraftContext,
    isOpen: isFormOpen(loaded, opening),
    data: draftData,
    error: draftError,
    isNotFound: isDraftNotFound(draftError),
    isPending: isDraftPending,
    isFetching: isDraftFetching,
  })
  if (
    entryData &&
    resolvedDraft.state === "ready" &&
    shouldLoadServerValues(loaded, { opening, entry: entryData, draft: resolvedDraft.draft }, isDirty)
  ) {
    loadServerValues(entryData, resolvedDraft.draft)
  }

  // A failed background refetch keeps the data already read: the error replaces the form only when there is none.
  const draftLoadError = resolvedDraft.state === "failed" ? resolvedDraft.message : null
  const errorEntry =
    !entryData && errorEntryQuery instanceof Error ? errorEntryQuery.message : draftLoadError
  const isLoadingForm = isLoadingEntry || (!!entryData && resolvedDraft.state === "loading")

  // A new entry or template. Template values still loading: the form starts once they arrive.
  const isAwaitingTemplateValues = isTemplateMode && openingValues === undefined
  const createStep = isCreate && seed && !isAwaitingTemplateValues ? newFormStep(loaded, opening, seedBranches) : "keep"
  if (createStep === "extend") {
    setLoaded({ opening, branches: seedBranches })
    setFormData((prev) => ({ ...createInitialFormData(editorBranches(seedBranches)), ...prev }))
  } else if (createStep === "start") {
    setLoaded({ opening, branches: seedBranches })
    setIsDirty(false)
    const values = openingValues ?? {}
    setFormData({ ...createInitialFormData(editorBranches(seedBranches)), ...values })
    setOpenedValues({})
    setTouchedLocales(touchedLocalesOf(seedBranches, values))
    if (isTemplateMode) {
      setTemplateAliases(new Set(Object.keys(values)))
      setTemplateName(templateMode.name)
      setTemplateNameError(undefined)
      setFieldErrors({})
    } else {
      setStatus(getInitialStatus(defaultValues, isDraftContext))
      setFieldErrors(foldFieldErrors(initialFieldErrors ?? [], seedBranches))
    }
  }

  const autoSlug = React.useMemo(
    () => (seed && isCreate ? newEntrySlug(seed, formData, localeConfig) : ""),
    [seed, isCreate, formData, localeConfig]
  )
  const form: EntryForm = {
    branches: seedBranches,
    isCreate,
    slug: isCreate ? autoSlug : slug,
    status,
    formData,
    openedValues,
    touchedLocales,
    localeConfig,
  }

  const handleDelete = async () => {
    if (!schemaSlug || !entryId) return
    const deleted = await deleteWithUndo({ slug: schemaSlug, id: entryId })
    if (!deleted) return
    releaseCloseGuard()
    onClose()
  }

  /** Toasts and returns true when a json field, or one touched json translation, holds invalid JSON. */
  const hasInvalidJson = (): boolean => {
    const field = findInvalidJsonLabel(form)
    if (field === null) return false
    toast.error(t("content.editor.json.error", { field }))
    return true
  }

  const handleLiveError = (err: unknown) => {
    const failure = liveSaveFailure(err)
    if (failure.kind === "invalid") {
      showFieldErrors(failure.errors)
    } else if (failure.kind === "updateConflict") {
      toast.error(t("content.editor.updateConflict"), {
        action: {
          label: t("content.editor.reload"),
          onClick: () => { void reload() },
        },
      })
    } else if (failure.kind === "slugDuplicate") {
      toast.error(t("content.editor.slugDuplicate"))
    } else {
      toast.error(failure.message ?? t("content.editor.save.error"))
    }
  }

  const handleSaveLive = async () => {
    if (!schemaSlug || !seed) return
    if (!isCreate && !entryId) return

    if (hasInvalidJson()) return

    setFieldErrors({})
    try {
      const payload = buildEntryPayload(form)
      // The version of the values in the form, not of the last refetch: a write made since then must conflict.
      const version = loaded?.entry?.updated_at
      const ifMatch = !isCreate && version != null ? String(version) : undefined
      const result = await saveContent({ slug: schemaSlug, id: isCreate ? undefined : entryId, data: payload, ifMatch })
      toast.success(isCreate ? t("content.editor.created.success") : t("content.editor.saved.success"))
      setIsDirty(false)
      releaseCloseGuard()
      onSaved?.({
        entryId: isCreate ? (result as { id?: string } | undefined)?.id : entryId,
        data: payload,
        isCreate,
      })
      goBack()
    } catch (err) {
      handleLiveError(err)
    }
  }

  /** Writes the form to the entry's draft. */
  const writeDraft = async (id: string) => {
    const saved = await saveDraft({ slug: schemaSlug, id, data: buildDraftPayload(form), version: draftVersion(loaded) })
    // Kept even if what follows fails (publish): the next save goes on top of this one.
    setLoaded((prev) => prev && { ...prev, savedVersion: saved.updated_at })
    setIsDirty(false)
  }

  const handlePublishDraft = async () => {
    if (!schemaSlug || !entryId || hasPendingValues) return
    // Publishing takes the stored draft: what is only in the form has to be saved to it first.
    if (isDirty && hasInvalidJson()) return
    setFieldErrors({})
    try {
      if (isDirty) await writeDraft(entryId)
      await publishDraft({ slug: schemaSlug, id: entryId })
      toast.success(t("content.editor.draftPublish.success"))
      releaseCloseGuard()
      goBack()
    } catch (err) {
      handleDraftError(err)
    }
  }

  const handleSaveDraftOnly = async () => {
    if (!schemaSlug || !entryId || !seed) return

    if (hasInvalidJson()) return

    setFieldErrors({})
    try {
      await writeDraft(entryId)
      toast.success(t("content.editor.draftSave.success"))
      releaseCloseGuard()
      goBack()
    } catch (err) {
      handleDraftError(err)
    }
  }

  const handleSaveTemplate = async () => {
    if (!templateMode || hasInvalidJson()) return
    const name = templateName.trim()
    if (!name) {
      setTemplateNameError(t("content.editor.templateMode.nameRequired"))
      return
    }
    setFieldErrors({})
    setTemplateNameError(undefined)
    setIsSavingTemplate(true)
    try {
      const values = pickTemplateValues(seedBranches, buildEntryPayload(form), templateAliases)
      const result = await templateMode.onSubmit({ name, values })
      if (result.ok) {
        setIsDirty(false)
        releaseCloseGuard()
        onClose()
        return
      }
      if (result.nameError) setTemplateNameError(result.nameError)
      if (result.fieldErrors && result.fieldErrors.length > 0) showFieldErrors(result.fieldErrors)
    } finally {
      setIsSavingTemplate(false)
    }
  }

  /** The submit button's path, shared with the palette's save action. */
  const handleSave = async () => {
    if (hasPendingValues) return
    if (isTemplateMode) {
      await handleSaveTemplate()
    } else if (effectiveDraftContext) {
      await handleSaveDraftOnly()
    } else {
      await handleSaveLive()
    }
  }

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault()
    await handleSave()
  }

  const isBusy = isSaving || isSavingDraft || isPublishing || isSavingTemplate
  const hasSaveDropdown = effectiveDraftContext

  const title = seed ? t(titleKey({ isCreate, template: templateMode }), { label: seed.label }) : ""
  const notFoundLabel = t("content.editor.seedNotFound", { slug: schemaSlug })

  const submitKey = isTemplateMode
    ? "content.editor.templateMode.save"
    : submitLabelKey({ isCreate, isDraftContext, effectiveDraftContext })
  const waitKey = hasPendingValues ? "content.editor.waitingForFiles" : submitKey
  const saveLabel = t(isBusy ? "content.editor.saving" : waitKey)

  const localization: RendererLocalization | undefined = localeConfig && activeLocale
    ? {
        config: localeConfig,
        activeLocale,
        fields: fieldStates,
        onCopyFromDefault: handleCopyFromDefault,
      }
    : undefined
  const capabilities: SchemaFormCapabilities = isTemplateMode
    ? { drafts: false, backrefs: false, delete: false, layoutBuilder: false, dangerZone: false }
    : { drafts: true, backrefs: true, delete: true, layoutBuilder: true, dangerZone: false }

  const handleTemplateNameChange = (name: string) => {
    setTemplateName(name)
    setTemplateNameError(undefined)
    setIsDirty(true)
    armCloseGuard()
  }
  const templateNameField: TemplateNameFieldProps | undefined = isTemplateMode
    ? { value: templateName, error: templateNameError, onChange: handleTemplateNameChange }
    : undefined

  const isFormOnScreen =
    !!seed && !isSeedLoading && !isLocaleConfigPending && !(entryId && (isLoadingForm || errorEntry)) && !builderMode
  useEntryPageActions({
    // The palette's entry actions (publish, delete) do not apply to a template.
    isPublished: open === true && !isTemplateMode,
    t,
    schemaSlug,
    entryId,
    title,
    ready: isFormOnScreen,
    isCreate,
    isDraftContext,
    effectiveDraftContext,
    hasSaveDropdown,
    hasPendingDraftNotice,
    hasRestrictedRefs,
    isReadOnly,
    isWorking: isBusy || hasPendingValues || isDeleting || isDiscarding,
    handlers: {
      save: handleSave,
      publishDraft: handlePublishDraft,
      requestDiscardDraft: () => setShowDiscardConfirm(true),
      remove: handleDelete,
    },
  })

  return {
    t,
    title,
    isCreate,
    isDraftContext,
    seed,
    isSeedLoading: isSeedLoading || isLocaleConfigPending || (isTemplateMode && templateMode.values === undefined),
    isLoadingEntry: isLoadingForm,
    errorEntry,
    notFoundLabel,
    showDiscardConfirm,
    setShowDiscardConfirm,
    effectiveDraftContext,
    hasPendingDraftNotice,
    isDiscarding,
    isDeleting,
    isPublishing,
    formData: viewFormData,
    fieldErrors,
    hasRestrictedRefs,
    setHasRestrictedRefs,
    builderMode,
    setBuilderMode,
    canEditLayoutFlag,
    closeGuard,
    branchById,
    layout,
    handleInputChange,
    goBack,
    navigate,
    handlePublishDraft,
    handleDiscardDraft,
    handleDelete,
    handleSubmit,
    isBusy,
    hasPendingValues,
    reportPendingValue,
    saveLabel,
    hasSaveDropdown,
    capabilities,
    schemaSlug,
    entryId,
    isReadOnly,
    setIsReadOnly,
    // Another language replaces the fields, and with them the uploads in progress.
    localeSwitcher: localeSwitcher && { ...localeSwitcher, disabled: hasPendingValues },
    localization,
    templateNameField,
  }
}
