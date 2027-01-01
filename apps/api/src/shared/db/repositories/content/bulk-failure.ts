// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { EntryNotFoundError, EntryReferencedError, HookValidationError, UniqueConflictError, UnreadableFieldError } from '@beechcms/core'

/** The `reason` of a bulk failure nobody can act on, shown as it is; the error itself is only logged. */
const UNEXPECTED_FAILURE = 'Database error'

/**
 * What a bulk operation reports for an id it could not write. The text of a database error names tables and
 * columns, so it goes to the log only; the errors kept as they are were written for the caller.
 */
export function bulkFailureReason(error: unknown, context: string): string {
  if (error instanceof EntryNotFoundError) return 'not-found'
  if (error instanceof UniqueConflictError) return `unique-conflict:${error.field}`
  if (
    error instanceof HookValidationError ||
    error instanceof EntryReferencedError ||
    error instanceof UnreadableFieldError
  ) {
    return error.message
  }
  console.error(`${context} failed:`, error)
  return UNEXPECTED_FAILURE
}
