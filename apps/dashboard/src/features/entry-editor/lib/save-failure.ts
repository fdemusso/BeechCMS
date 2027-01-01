// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Why a save was refused, and so what the editor offers next. Pure: the hook turns it into toasts and field errors. */

import { CONTENT_ERROR_CODES, contentErrorCode } from "@/features/content-management"
import { isApiError } from "@/lib/http/api-error"
import type { ApiFieldError } from "./localized-form"

type InvalidFields = { kind: "invalid"; errors: readonly ApiFieldError[] }
/** `message` is null when what was thrown is not an error. */
type OtherFailure = { kind: "other"; message: string | null }

export type LiveSaveFailure = InvalidFields | OtherFailure | { kind: "updateConflict" } | { kind: "slugDuplicate" }

export type DraftFailure =
  | InvalidFields
  | OtherFailure
  /** `recovery`: load what the server holds now, or discard a draft that can no longer be published. */
  | { kind: "conflict"; recovery: "reload" | "discard"; detail: string | undefined }

function invalidFields(error: unknown): InvalidFields | null {
  if (!isApiError(error) || error.status !== 400 || !error.data?.errors?.length) return null
  return { kind: "invalid", errors: error.data.errors as ApiFieldError[] }
}

function otherFailure(error: unknown): OtherFailure {
  return { kind: "other", message: error instanceof Error ? error.message : null }
}

export function liveSaveFailure(error: unknown): LiveSaveFailure {
  if (isApiError(error) && error.status === 409) {
    return { kind: contentErrorCode(error) === CONTENT_ERROR_CODES.UPDATE_CONFLICT ? "updateConflict" : "slugDuplicate" }
  }
  return invalidFields(error) ?? otherFailure(error)
}

/** For a draft save and a draft publish alike. */
export function draftFailure(error: unknown): DraftFailure {
  if (isApiError(error) && error.status === 409) {
    const code = contentErrorCode(error)
    const detail = error.data?.detail
    if (code === CONTENT_ERROR_CODES.DRAFT_PUBLISH_CONFLICT) return { kind: "conflict", recovery: "discard", detail }
    if (code === CONTENT_ERROR_CODES.DRAFT_SAVE_CONFLICT) return { kind: "conflict", recovery: "reload", detail }
  }
  return invalidFields(error) ?? otherFailure(error)
}

/** The API answered that the entry has no draft. */
export function isDraftNotFound(error: unknown): boolean {
  return contentErrorCode(error) === CONTENT_ERROR_CODES.DRAFT_NOT_FOUND
}
