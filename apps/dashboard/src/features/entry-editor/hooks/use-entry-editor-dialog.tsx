// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024â€“2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/* eslint-disable react-hooks/set-state-in-effect */

import * as React from "react"
import { useTranslation } from "react-i18next"
import { useNavigate, useBlocker } from "react-router-dom"
import { toast } from "sonner"
import { isApiError } from "@/lib/http/api-error"
import {
  slugify,
  generateDefaultLayout,
  carriesLocalizedContent,
  hasLocalizedSubFields,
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
  CONTENT_ERROR_CODES,
  contentErrorCode,
} from "@/features/content-management"
import { useActiveSeed, useLocaleConfig } from "@/features/shared"
import { usePermissions } from "@/features/shared/hooks/use-permissions"
// Module path, not the barrel: suites mock the barrel with a fixed object.
import { useDeclarePageActions } from "@/features/shared/hooks/use-page-actions"
import { Loader as Loader2 } from '@/components/icons'
import type { RendererBranchMap, RendererLocalization } from "../renderer/layout-renderer"
import { LocaleSwitcher } from "../renderer/locale-switcher"
import { TemplateNameField } from "../renderer/template-name-field"
import {
  buildLocalizedPatch,
  findInvalidLocalizedJson,
  foldFieldErrors,
  localeCompletion,
  localizedFieldStates,
  markTouched,
  projectLocale,
  touchedLocalesOf,
  type ApiFieldError,
  type TouchedLocales,
} from "../lib/localized-form"
import { localeValue, withLocaleValue } from "@/lib/localized-value"
import { buildCompositePatch } from "../lib/localized-composites"
import { buildEntryPageActions, type EntryPageActionHandlers } from "../lib/entry-page-actions"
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

export interface EditorBranch {
  alias: string
  label: string
  type: string
  [key: string]: unknown
}

function slugFromText(text: string): string {
  return slugify(text)
}

function createEmptyRichtextDoc(): Record<string, unknown> {
  return {
    type: "doc",
    content: [{ type: "paragraph" }],
  }
}

function createInitialFormData(branches: EditorBranch[]): Record<string, unknown> {
  const initial: Record<string, unknown> = {}
  for (const branch of branches) {
    // The server applies defaults only to absent fields, and the form sends every field: prefill them here.
    if (branch.default !== undefined) {
      initial[branch.alias] = branch.default
    } else if (branch.type === "boolean") {
      initial[branch.alias] = false
    } else if (branch.type === "richtext") {
      initial[branch.alias] = createEmptyRichtextDoc()
    } else if (branch.type === "relation") {
      initial[branch.alias] = branch.multiple ? [] : null
    } else {
      initial[branch.alias] = ""
    }
  }
  return initial
}

function deriveAutoSlugText(rawValue: unknown): string {
  if (typeof rawValue === "string") {
    return rawValue
  }
  if (typeof rawValue === "number" || typeof rawValue === "boolean") {
    return String(rawValue)
  }
  return ""
}

export function getInitialStatus(
  defaultValues?: Record<string, unknown>,
  isDraftContext?: boolean
): string {
  if (
    defaultValues &&
    Object.hasOwn(defaultValues, "status") &&
    typeof defaultValues.status === "string" &&
    defaultValues.status
  ) {
    return defaultValues.status
  }
  return isDraftContext ? "draft" : "published"
}

/** The JSON editor emits text: parse the `json` sub-fields of one record. Invalid text is kept, so the server reports it. */
function parseJsonSubFields(fields: readonly Branch[], record: unknown): unknown {
  if (typeof record !== "object" || record === null || Array.isArray(record)) return record
  const parsed: Record<string, unknown> = { ...record }
  for (const sub of fields) {
    const text = parsed[sub.alias]
    if (sub.type !== "json" || typeof text !== "string") continue
    try {
      parsed[sub.alias] = text.trim() ? JSON.parse(text) : ""
    } catch {
      // not JSON yet: sent as typed
    }
  }
  return parsed
}

export function prepareSubmissionPayload({
  branches,
  formData,
  slug,
  status,
}: {
  branches: EditorBranch[]
  formData: Record<string, unknown>
  slug: string
  status: string
}): Record<string, unknown> {
  const processed: Record<string, unknown> = {}

  for (const branch of branches) {
    if (!Object.hasOwn(formData, branch.alias)) continue
    const value = formData[branch.alias]
    if (branch.type === "relation" && value === "") {
      processed[branch.alias] = branch.multiple ? [] : null
    } else if (branch.type === "json") {
      // Invariant: empty string, whitespace, null, or undefined normalizes to an empty valid object {}
      if (value === undefined || value === null || value === "" || (typeof value === "string" && !value.trim())) {
        processed[branch.alias] = {}
      } else if (typeof value === "string") {
        try {
          processed[branch.alias] = JSON.parse(value)
        } catch {
          processed[branch.alias] = value
        }
      } else {
        processed[branch.alias] = value
      }
    } else if (branch.type === "group") {
      if (value !== undefined) processed[branch.alias] = parseJsonSubFields((branch.fields ?? []) as Branch[], value)
    } else if (branch.type === "repeater" && Array.isArray(value)) {
      processed[branch.alias] = value.map((item) => parseJsonSubFields((branch.fields ?? []) as Branch[], item))
    } else if (value !== undefined) {
      processed[branch.alias] = value
    }
  }

  return {
    slug: slug.trim() || null,
    status: status.trim() || "published",
    ...processed,
  }
}

export function validateEntryJsonFields(
  branches: EditorBranch[],
  formData: Record<string, unknown>
): { isValid: true } | { isValid: false; errorFieldLabel: string } {
  for (const branch of branches) {
    if (branch.type !== "json") continue
    const value = Object.hasOwn(formData, branch.alias) ? formData[branch.alias] : undefined
    if (value === undefined || value === null || value === "") continue
    if (typeof value === "string") {
      if (!value.trim()) continue // Empty whitespace will be normalized to {}
      try {
        JSON.parse(value)
      } catch {
        return { isValid: false, errorFieldLabel: branch.label }
      }
    }
  }
  return { isValid: true }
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
}: UseEntryEditorDialogProps): SchemaFormViewModel {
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

  const effectiveDraftContext = isDraftContext && !isCreate && !!entryId && !!seed?.allowDrafts

  const [showDiscardConfirm, setShowDiscardConfirm] = React.useState(false)

  const { data: draftData, refetch: refetchDraft } = useDraftEntry(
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
  const [slugTouched, setSlugTouched] = React.useState(false)
  const [isDirty, setIsDirty] = React.useState(false)
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({})
  const [hasRestrictedRefs, setHasRestrictedRefs] = React.useState(false)
  const [builderMode, setBuilderMode] = React.useState(false)
  const [isReadOnly, setIsReadOnly] = React.useState(readonly ?? false)
  const hasJustSavedRef = React.useRef(false)
  const [templateName, setTemplateName] = React.useState("")
  const [templateNameError, setTemplateNameError] = React.useState<string | undefined>(undefined)
  const [templateAliases, setTemplateAliases] = React.useState<ReadonlySet<string>>(() => new Set())
  const [isSavingTemplate, setIsSavingTemplate] = React.useState(false)

  React.useEffect(() => {
    setIsReadOnly(readonly ?? false)
  }, [readonly])

  const { canGlobally } = usePermissions()
  const canEditLayoutFlag = canGlobally("manage_seeds")

  const blocker = useBlocker(() => isDirty && !hasJustSavedRef.current)

  const branches: EditorBranch[] = React.useMemo(
    () => (seed?.branches as unknown as EditorBranch[]) ?? [],
    [seed]
  )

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
  const seedCarriesLocalized = React.useMemo(() => seedBranches.some(carriesLocalizedContent), [seedBranches])
  const projectLocaleConfig = useLocaleConfig()
  // Scoped to the active seed: a seed without localized content edits exactly as before, even when another seed is localized.
  const localeConfig = seedCarriesLocalized ? projectLocaleConfig : undefined
  const isLocaleConfigPending = seedCarriesLocalized && !projectLocaleConfig
  const [selectedLocale, setSelectedLocale] = React.useState<string | undefined>(undefined)
  const activeLocale = localeConfig
    ? (selectedLocale && localeConfig.locales.includes(selectedLocale) ? selectedLocale : localeConfig.defaultLocale)
    : undefined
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
  }, [localizedByAlias, localeConfig, activeLocale, isTemplateMode])

  /** "Copy from default": writes the default-locale value into the active locale (a touched edit like any other). */
  const handleCopyFromDefault = React.useCallback((alias: string) => {
    const localizedBranch = localizedByAlias.get(alias)
    if (!localizedBranch || !localeConfig) return
    handleInputChange(alias, localeValue(localizedBranch, formData[alias], localeConfig.defaultLocale, localeConfig))
  }, [localizedByAlias, localeConfig, formData, handleInputChange])

  const goBack = React.useCallback(() => {
    if (effectiveDraftContext || (isDraftContext && isCreate)) {
      navigate("/drafts")
    } else {
      onClose()
    }
  }, [effectiveDraftContext, isDraftContext, isCreate, navigate, onClose])

  const reloadDraft = async () => {
    const [live, draft] = await Promise.all([refetchEntry(), refetchDraft()])
    if (live.isError || draft.isError || !live.data) {
      toast.error(t("content.editor.save.error"))
      return
    }
    const reloaded = { ...live.data.data, ...draft.data }
    setFormData(reloaded)
    setOpenedValues(reloaded)
    setStatus(live.data.status ?? "draft")
    setSlug(live.data.slug ?? "")
    setFieldErrors({})
    setTouchedLocales({})
    setIsDirty(false)
  }

  const handleDraftError = (err: unknown) => {
    const apiError = isApiError(err) ? err : null
    if (apiError?.status === 400 && apiError.data?.errors?.length) {
      const errors = apiError.data.errors as ApiFieldError[]
      setFieldErrors(foldFieldErrors(errors, seedBranches))
      toast.error(t("content.editor.validation.error", { count: errors.length }))
      return
    }
    const code = contentErrorCode(err)
    if (apiError?.status === 409 && (
      code === CONTENT_ERROR_CODES.DRAFT_SAVE_CONFLICT ||
      code === CONTENT_ERROR_CODES.DRAFT_PUBLISH_CONFLICT
    )) {
      const publishConflict = code === CONTENT_ERROR_CODES.DRAFT_PUBLISH_CONFLICT
      toast.error(apiError.data?.detail || t("content.editor.updateConflict"), {
        action: {
          label: t(publishConflict ? "content.editor.discardDraft.label" : "content.editor.reload"),
          onClick: () => {
            if (publishConflict) setShowDiscardConfirm(true)
            else void reloadDraft()
          },
        },
      })
      return
    }
    toast.error(err instanceof Error ? err.message : t("content.editor.save.error"))
  }

  const handlePublishDraft = async () => {
    if (!schemaSlug || !entryId) return
    setFieldErrors({})
    try {
      await publishDraft({ slug: schemaSlug, id: entryId })
      toast.success(t("content.editor.draftPublish.success"))
      hasJustSavedRef.current = true
      if (effectiveDraftContext) {
        navigate("/drafts")
      } else {
        onClose()
      }
    } catch (err) {
      handleDraftError(err)
    }
  }

  const handleDiscardDraft = async () => {
    if (!schemaSlug || !entryId) return
    try {
      await discardDraft({ slug: schemaSlug, id: entryId })
      toast.success(t("content.editor.draftDiscard.success"))
      if (effectiveDraftContext) {
        hasJustSavedRef.current = true
        navigate("/drafts")
      } else {
        onClose()
      }
    } catch {
      toast.error(t("content.editor.save.error"))
    } finally {
      setShowDiscardConfirm(false)
    }
  }

  // Sync live data and draft data from queries to local state
  const [prevEntryData, setPrevEntryData] = React.useState<unknown>(undefined)
  const [prevDraftData, setPrevDraftData] = React.useState<unknown>(undefined)
  const [prevEffectiveDraftContext, setPrevEffectiveDraftContext] = React.useState<boolean | undefined>(undefined)

  const hasNewEntryData = entryData !== prevEntryData
  const hasNewDraftData = draftData !== prevDraftData
  const hasNewContext = effectiveDraftContext !== prevEffectiveDraftContext

  if (hasNewEntryData || hasNewDraftData || hasNewContext) {
    if (hasNewEntryData) setPrevEntryData(entryData)
    if (hasNewDraftData) setPrevDraftData(draftData)
    if (hasNewContext) setPrevEffectiveDraftContext(effectiveDraftContext)

    if (entryData) {
      const liveData = entryData.data ?? {}
      const activeDraft = effectiveDraftContext ? (draftData as Record<string, unknown> | undefined) : undefined
      const serverValues = activeDraft ? { ...liveData, ...activeDraft } : liveData
      setFormData(serverValues)
      setOpenedValues(serverValues)
      setStatus(entryData.status ?? "draft")
      setSlug(entryData.slug ?? "")
      setIsDirty(false)
      setTouchedLocales({})
    }
  }

  const errorEntry =
    errorEntryQuery instanceof Error ? errorEntryQuery.message : null

  // Initialize form for create mode
  const [prevSeed, setPrevSeed] = React.useState<unknown>(undefined)
  const [prevIsCreate, setPrevIsCreate] = React.useState<boolean | undefined>(undefined)
  const [prevBranches, setPrevBranches] = React.useState<EditorBranch[] | undefined>(undefined)
  const [prevDefaultValues, setPrevDefaultValues] = React.useState<Record<string, unknown> | undefined>(undefined)
  const [prevInitialFieldErrors, setPrevInitialFieldErrors] = React.useState<readonly ApiFieldError[] | undefined>(
    undefined
  )
  const [prevIsDraftContext, setPrevIsDraftContext] = React.useState<boolean | undefined>(undefined)
  const openingValues = isTemplateMode ? templateMode.values : defaultValues
  // Template values still loading: leave the markers alone so the block runs again once they arrive.
  const isAwaitingTemplateValues = isTemplateMode && openingValues === undefined
  if (
    !isAwaitingTemplateValues &&
    (seed !== prevSeed ||
      isCreate !== prevIsCreate ||
      branches !== prevBranches ||
      openingValues !== prevDefaultValues ||
      initialFieldErrors !== prevInitialFieldErrors ||
      isDraftContext !== prevIsDraftContext)
  ) {
    setPrevSeed(seed)
    setPrevIsCreate(isCreate)
    setPrevBranches(branches)
    setPrevDefaultValues(openingValues)
    setPrevInitialFieldErrors(initialFieldErrors)
    setPrevIsDraftContext(isDraftContext)
    if (seed && isCreate && isTemplateMode) {
      const values = openingValues ?? {}
      setFormData({ ...createInitialFormData(branches), ...values })
      setOpenedValues({})
      setTouchedLocales(touchedLocalesOf(seedBranches, values))
      setTemplateAliases(new Set(Object.keys(values)))
      setTemplateName(templateMode.name)
      setTemplateNameError(undefined)
      setFieldErrors({})
    } else if (seed && isCreate) {
      setFormData({ ...createInitialFormData(branches), ...(defaultValues ?? {}) })
      setOpenedValues({})
      setStatus(getInitialStatus(defaultValues, isDraftContext))
      setSlug("")
      setSlugTouched(false)
      setTouchedLocales(touchedLocalesOf(seedBranches, defaultValues ?? {}))
      setFieldErrors(foldFieldErrors(initialFieldErrors ?? [], seedBranches))
    }
  }

  // Auto-slug from first text field
  const firstTextBranch = React.useMemo(() => seedBranches.find((b) => b.type === "text"), [seedBranches])
  const firstTextAlias = firstTextBranch?.alias
  const rawFirstTextValue =
    firstTextAlias && Object.hasOwn(formData, firstTextAlias) ? formData[firstTextAlias] : undefined
  // Slugs are global, never translated (brief §5): a localized source field feeds the slug from its default locale.
  const firstTextValue =
    firstTextBranch && localeConfig && localizedByAlias.has(firstTextBranch.alias)
      ? localeValue(firstTextBranch, rawFirstTextValue, localeConfig.defaultLocale, localeConfig)
      : rawFirstTextValue

  React.useEffect(() => {
    if (!isCreate || slugTouched || firstTextAlias == null) return
    const textText = deriveAutoSlugText(firstTextValue)
    setSlug(slugFromText(textText))
  }, [isCreate, slugTouched, firstTextAlias, firstTextValue])

  const handleDelete = async () => {
    if (!schemaSlug || !entryId) return
    const deleted = await deleteWithUndo({ slug: schemaSlug, id: entryId })
    if (!deleted) return
    hasJustSavedRef.current = true
    onClose()
  }

  /**
   * Non-localized branches keep today's payload rules; localized ones send only the touched locales, and localized
   * sub-fields only the changed ones (patch semantics).
   */
  const buildPayload = (): Record<string, unknown> => {
    const payload = prepareSubmissionPayload({
      branches: localeConfig ? branches.filter((branch) => !localizedByAlias.has(branch.alias)) : branches,
      formData,
      slug,
      status,
    })
    if (!localeConfig) return payload
    for (const branch of seedBranches.filter(hasLocalizedSubFields)) {
      if (!Object.hasOwn(payload, branch.alias)) continue
      payload[branch.alias] = buildCompositePatch(branch, payload[branch.alias], openedValues[branch.alias], localeConfig)
    }
    return { ...payload, ...buildLocalizedPatch(seedBranches, formData, touchedLocales, localeConfig) }
  }

  /** Toasts and returns true when a json field, or one touched json translation, holds invalid JSON. */
  const hasInvalidJson = (): boolean => {
    const jsonValidation = validateEntryJsonFields(branches, formData)
    if (!jsonValidation.isValid) {
      toast.error(t("content.editor.json.error", { field: jsonValidation.errorFieldLabel }))
      return true
    }
    const invalidTranslation = localeConfig
      ? findInvalidLocalizedJson(seedBranches, formData, touchedLocales, localeConfig)
      : null
    if (invalidTranslation) {
      toast.error(t("content.editor.json.error", {
        field: `${invalidTranslation.label} (${invalidTranslation.locale.toUpperCase()})`,
      }))
      return true
    }
    return false
  }

  const handleSaveLive = async () => {
    if (!schemaSlug || !seed) return
    if (!isCreate && !entryId) return

    if (hasInvalidJson()) return

    setFieldErrors({})
    try {
      const payload = buildPayload()
      const ifMatch = !isCreate && entryData?.updated_at != null ? String(entryData.updated_at) : undefined
      const result = await saveContent({ slug: schemaSlug, id: isCreate ? undefined : entryId, data: payload, ifMatch })
      toast.success(isCreate ? t("content.editor.created.success") : t("content.editor.saved.success"))
      setIsDirty(false)
      hasJustSavedRef.current = true
      onSaved?.({
        entryId: isCreate ? (result as { id?: string } | undefined)?.id : entryId,
        data: payload,
        isCreate,
      })
      if (isDraftContext && isCreate) {
        navigate("/drafts")
      } else {
        onClose()
      }
    } catch (err) {
      const apiError = isApiError(err) ? err : null
      if (apiError?.status === 409) {
        if (contentErrorCode(err) === CONTENT_ERROR_CODES.UPDATE_CONFLICT) {
          toast.error(t("content.editor.updateConflict"), {
            action: {
              label: t("content.editor.reload"),
              onClick: () => { void refetchEntry() },
            },
          })
          return
        }
        toast.error(t("content.editor.slugDuplicate"))
        return
      }
      if (apiError?.status === 400) {
        const errors = apiError.data?.errors as ApiFieldError[] | undefined
        if (errors && errors.length > 0) {
          setFieldErrors(foldFieldErrors(errors, seedBranches))
          toast.error(t("content.editor.validation.error", { count: errors.length }))
          return
        }
      }
      toast.error(err instanceof Error ? err.message : t("content.editor.save.error"))
    }
  }

  const handleSaveDraftOnly = async () => {
    if (!schemaSlug || !entryId || !seed) return

    if (hasInvalidJson()) return

    setFieldErrors({})
    try {
      const fullPayload = buildPayload()
      const draftPayload = { ...fullPayload }
      delete draftPayload.slug
      delete draftPayload.status
      await saveDraft({ slug: schemaSlug, id: entryId, data: draftPayload })
      toast.success(t("content.editor.draftSave.success"))
      setIsDirty(false)
      hasJustSavedRef.current = true
      if (effectiveDraftContext) {
        navigate("/drafts")
      } else {
        onClose()
      }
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
      const values = pickTemplateValues(seedBranches, buildPayload(), templateAliases)
      const result = await templateMode.onSubmit({ name, values })
      if (result.ok) {
        setIsDirty(false)
        hasJustSavedRef.current = true
        onClose()
        return
      }
      if (result.nameError) setTemplateNameError(result.nameError)
      if (result.fieldErrors && result.fieldErrors.length > 0) {
        setFieldErrors(foldFieldErrors(result.fieldErrors, seedBranches))
        toast.error(t("content.editor.validation.error", { count: result.fieldErrors.length }))
      }
    } finally {
      setIsSavingTemplate(false)
    }
  }

  /** The submit button's path, shared with the palette's save action. */
  const handleSave = async () => {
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
  const hasSaveDropdown = effectiveDraftContext && !isCreate && !!entryId && !!seed?.allowDrafts

  const templateTitleKey = templateMode?.isExisting
    ? "content.editor.templateMode.editTitle"
    : "content.editor.templateMode.newTitle"
  const title = seed
    ? (isTemplateMode
      ? t(templateTitleKey, { label: seed.label })
      : isCreate
      ? t("content.editor.newEntry", { label: seed.label })
      : t("content.editor.editEntry", { label: seed.label }))
    : ""

  const notFoundLabel = t("content.editor.seedNotFound", { slug: schemaSlug })

  let saveLabel: React.ReactNode
  if (isBusy) {
    saveLabel = (
      <>
        <Loader2 className="mr-2 size-4 animate-spin" />
        {t("content.editor.saving")}
      </>
    )
  } else if (isTemplateMode) {
    saveLabel = t("content.editor.templateMode.save")
  } else if (effectiveDraftContext || (isDraftContext && isCreate)) {
    saveLabel = t("content.editor.saveDraft")
  } else if (isCreate) {
    saveLabel = t("common.create")
  } else {
    saveLabel = t("common.action.save")
  }

  const fieldStates = React.useMemo(
    () => (localeConfig && activeLocale ? localizedFieldStates(seedBranches, formData, activeLocale, localeConfig) : {}),
    [seedBranches, formData, activeLocale, localeConfig]
  )
  const completion = React.useMemo(
    () => (localeConfig ? localeCompletion(seedBranches, formData, localeConfig) : {}),
    [seedBranches, formData, localeConfig]
  )
  const viewFormData = React.useMemo(
    () => (localeConfig && activeLocale ? projectLocale(seedBranches, formData, activeLocale, localeConfig) : formData),
    [seedBranches, formData, activeLocale, localeConfig]
  )
  // With one content language, dictionaries are still edited (under the default locale), but there is nothing to switch.
  const isMultilingual = localeConfig !== undefined && localeConfig.locales.length > 1
  const localization: RendererLocalization | undefined = localeConfig && activeLocale
    ? {
        config: localeConfig,
        activeLocale,
        // With one language the top-level fields show no locale signals.
        fields: isMultilingual ? fieldStates : {},
        onCopyFromDefault: handleCopyFromDefault,
      }
    : undefined
  const headerSlot = isMultilingual && localeConfig && activeLocale ? (
    <LocaleSwitcher
      locales={localeConfig.locales}
      defaultLocale={localeConfig.defaultLocale}
      activeLocale={activeLocale}
      completion={completion}
      onLocaleChange={setSelectedLocale}
    />
  ) : undefined

  const capabilities: SchemaFormCapabilities = isTemplateMode
    ? { drafts: false, backrefs: false, delete: false, layoutBuilder: false, dangerZone: false }
    : { drafts: true, backrefs: true, delete: true, layoutBuilder: true, dangerZone: false }

  const formLeadSlot = isTemplateMode ? (
    <TemplateNameField
      value={templateName}
      error={templateNameError}
      onChange={(name) => {
        setTemplateName(name)
        setTemplateNameError(undefined)
        setIsDirty(true)
      }}
    />
  ) : undefined

  // Handlers are re-created every render; the ref keeps the declaration from re-publishing per keystroke.
  const latestHandlers = {
    save: handleSave,
    publishDraft: handlePublishDraft,
    requestDiscardDraft: () => setShowDiscardConfirm(true),
    remove: handleDelete,
  }
  const handlersRef = React.useRef(latestHandlers)
  React.useEffect(() => {
    handlersRef.current = latestHandlers
  })
  const pageActionHandlers = React.useMemo<EntryPageActionHandlers>(
    () => ({
      save: () => void handlersRef.current.save(),
      publishDraft: () => void handlersRef.current.publishDraft(),
      requestDiscardDraft: () => handlersRef.current.requestDiscardDraft(),
      remove: () => void handlersRef.current.remove(),
    }),
    [],
  )

  const isFormOnScreen =
    !!seed && !isSeedLoading && !isLocaleConfigPending && !(entryId && (isLoadingEntry || errorEntry)) && !builderMode
  const isWorking = isBusy || isDeleting || isDiscarding
  const declaration = React.useMemo(
    () =>
      buildEntryPageActions({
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
        isWorking,
        handlers: pageActionHandlers,
      }),
    [
      t, schemaSlug, entryId, title, isFormOnScreen, isCreate, isDraftContext, effectiveDraftContext,
      hasSaveDropdown, hasPendingDraftNotice, hasRestrictedRefs, isReadOnly, isWorking, pageActionHandlers,
    ],
  )
  // The palette's entry actions (publish, delete) do not apply to a template.
  useDeclarePageActions(open && !isTemplateMode ? declaration : null)

  return {
    t,
    title,
    isCreate,
    isDraftContext,
    seed,
    isSeedLoading: isSeedLoading || isLocaleConfigPending || (isTemplateMode && templateMode.values === undefined),
    isLoadingEntry,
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
    blocker,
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
    saveLabel,
    hasSaveDropdown,
    capabilities,
    schemaSlug,
    entryId,
    isReadOnly,
    setIsReadOnly,
    headerSlot,
    localization,
    formLeadSlot,
  }
}
