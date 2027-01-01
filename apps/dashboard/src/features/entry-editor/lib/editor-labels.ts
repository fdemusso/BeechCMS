// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** The translation keys of the editor's title and submit button, for what it is open on. */

interface SubmitLabelInput {
  readonly isCreate: boolean
  readonly isDraftContext: boolean
  readonly effectiveDraftContext: boolean
}

export function submitLabelKey({ isCreate, isDraftContext, effectiveDraftContext }: SubmitLabelInput): string {
  if (effectiveDraftContext || (isDraftContext && isCreate)) return "content.editor.saveDraft"
  return isCreate ? "common.create" : "common.action.save"
}

interface TitleInput {
  readonly isCreate: boolean
  /** Set while the editor edits an entry template instead of an entry. */
  readonly template: { readonly isExisting: boolean } | undefined
}

export function titleKey({ isCreate, template }: TitleInput): string {
  if (template) return template.isExisting ? "content.editor.templateMode.editTitle" : "content.editor.templateMode.newTitle"
  return isCreate ? "content.editor.newEntry" : "content.editor.editEntry"
}
