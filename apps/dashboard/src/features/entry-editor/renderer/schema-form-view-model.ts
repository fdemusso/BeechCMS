// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type React from "react"
import type { TFunction } from "i18next"
import type { FormLayout } from "@beechcms/core"
import type { NavigateFunction } from "react-router-dom"
import type { UnsavedChangesGuard } from "../hooks/use-unsaved-changes-guard"
import type { RendererBranchMap, RendererLocalization } from "./layout-renderer"

/**
 * Capability flags gate the *entry-specific* chrome of the shell.
 * The content hook (useEntryEditorDialog) sets every flag true.
 * The Seed hook (sprint 09) sets drafts/backrefs/delete/layoutBuilder false.
 *
 * SPRINT 10 NOTE: capabilities is intentionally an open object so future
 * consumers (e.g. a repeater sub-form) can add flags without touching the shell.
 */
export interface SchemaFormCapabilities {
  readonly drafts: boolean        // draft notices + save-draft dropdown
  readonly backrefs: boolean      // ReferencedByPanel in edit mode
  readonly delete: boolean        // destructive delete button + confirm
  readonly layoutBuilder: boolean // the "edit layout" pencil + BuilderPane
  readonly dangerZone: boolean    // Sprint 06: Danger Zone section (Seeds only, edit mode)
}

/**
 * The complete shape SchemaFormShell consumes. Any hook that implements this
 * interface can drive the shell. `useEntryEditorDialog` is the first implementer;
 * `useSeedEditorDialog` (sprint 09) is the second.
 */
export interface SchemaFormViewModel {
  t: TFunction
  title: string                   // precomputed by the hook (was inlined as pageTitle)
  isCreate: boolean
  isDraftContext?: boolean

  // schema + form state
  seed: { label: string; slug: string } | null
  layout: FormLayout | null
  branchById: RendererBranchMap
  formData: Record<string, unknown>
  fieldErrors: Record<string, string>

  // loading / error
  isSeedLoading: boolean
  isLoadingEntry: boolean
  errorEntry: string | null
  notFoundLabel: string           // what to show when seed is null (slug, etc.)

  // submit
  handleInputChange: (alias: string, value: unknown) => void
  handleSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void | Promise<void>
  isBusy: boolean
  /** A field is still uploading or checking a file: saving waits for it. */
  hasPendingValues: boolean
  reportPendingValue: (change: 1 | -1) => void
  saveLabel: string               // hook decides "Create" / "Save" / "Save draft" / "Saving..." / "Waiting for files..."

  // navigation / dirty guard
  goBack: () => void
  closeGuard: UnsavedChangesGuard

  // capabilities + their handlers (only read when the matching flag is true)
  capabilities: SchemaFormCapabilities

  // danger zone (read only when capabilities.dangerZone && !isCreate)
  dangerZoneSlot?: React.ReactNode

  // drafts (read only when capabilities.drafts)
  effectiveDraftContext: boolean
  hasPendingDraftNotice: boolean
  hasSaveDropdown: boolean
  isPublishing: boolean
  isDiscarding: boolean
  showDiscardConfirm: boolean
  setShowDiscardConfirm: (v: boolean) => void
  handlePublishDraft: () => void
  handleDiscardDraft: () => void
  navigate: NavigateFunction
  schemaSlug: string
  entryId: string | undefined

  // delete (read only when capabilities.delete)
  isDeleting: boolean
  handleDelete: () => void
  hasRestrictedRefs: boolean
  setHasRestrictedRefs: (v: boolean) => void

  // layout builder (read only when capabilities.layoutBuilder)
  canEditLayoutFlag: boolean
  builderMode: boolean
  setBuilderMode: (v: boolean) => void

  // readonly mode
  isReadOnly?: boolean
  setIsReadOnly?: (v: boolean) => void

  // content localization (entry editor only; both absent → the shell renders exactly as before)
  /** Extra header control rendered first in the top-right action group (the entry editor's locale switcher). */
  headerSlot?: React.ReactNode
  /** Forwarded to LayoutRenderer; see {@link RendererLocalization}. */
  localization?: RendererLocalization
  /** Rendered first in the form body, above the layout (the entry dialog's template name field). Absent: nothing. */
  formLeadSlot?: React.ReactNode
}
