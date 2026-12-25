// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

export const CONTENT_ERRORS = {
  INVALID_SLUG: 'Invalid slug',
  INVALID_SLUG_OR_ID: 'Invalid slug or id',
  INVALID_JSON_BODY: 'Invalid JSON body',
  NOT_FOUND: 'Not found',
  SEED_NOT_FOUND: 'Seed not found',
  DATABASE_ERROR: 'Database error',
  SLUG_CONFLICT: 'Slug already exists for this schema',
  UPDATE_CONFLICT: 'The entry was modified after you last read it. Reload the entry and reapply your changes.',
  DRAFT_SAVE_CONFLICT: 'The draft was saved by someone else after you last read it. Reload the draft and reapply your changes.',
  SENSITIVE_FIELD_EDIT: 'Cannot edit sensitive fields',
  BULK_SIZE_EXCEEDED: 'Cannot edit more than 500 entries at once',
  FIELD_NOT_BULK_EDITABLE: 'Field cannot be bulk-edited',
  INVALID_EXPORT_FORMAT: 'Unsupported export format',
  CSV_REQUIRES_FLAT_SEED: 'CSV cannot represent relation, repeater, group, tags or json fields — request format=ndjson',
  EXPORT_TOO_LARGE: 'Export exceeds the synchronous row limit — narrow the filter or search range',
  INVALID_IMPORT_FORMAT: 'Unsupported import format',
  IMPORT_OBJECT_KEY_REQUIRED: 'objectKey is required',
  IMPORT_OBJECT_FORBIDDEN: 'objectKey must be an import file uploaded by the caller',
  IMPORT_OBJECT_NOT_FOUND: 'No uploaded object found for that key',
  IMPORT_FILE_TOO_LARGE: 'Import file exceeds the maximum size — split the file and retry',
  IMPORT_JOBS_SEED_MISSING: 'The import_jobs system content type is not installed — run database migrations',
  IMPORT_JOB_NOT_FOUND: 'Import job not found',
  IMPORT_JOB_FORBIDDEN: 'Not authorized to read this import job',
  INVALID_VIEW: 'Invalid view payload',
  VIEW_NOT_FOUND: 'View not found',
  VIEW_TYPE_NOT_AUTHORIZED: 'This view type is not authorized for this content type',
  VIEW_LAST_TABLE: 'A content type must keep at least one Table view',
  VIEW_ORDER_MISMATCH: 'The order must list every visible view of this content type exactly once',
  INVALID_ENTRY_TEMPLATE: 'Invalid entry template payload',
  ENTRY_TEMPLATE_NOT_FOUND: 'Entry template not found',
  ENTRY_TEMPLATE_NAME_TAKEN: 'An entry template with this name already exists for this content type',
  ENTRY_TEMPLATE_LIMIT_REACHED: 'A content type can have at most 20 entry templates',
  ENTRY_TEMPLATE_UNKNOWN_FIELD: 'This content type has no field with this name',
  ENTRY_TEMPLATE_RESTRICTED_FIELD: 'Restricted fields cannot be pre-filled by an entry template',
  ENTRY_TEMPLATE_CONFIDENTIAL_FORBIDDEN: 'Writing confidential values requires read and create access on this content type',
} as const

/**
 * Default ceiling on the R2 object an import job will read. Matches DEFAULT_MAX_UPLOAD_BYTES in
 * features/upload/index.ts:L15 — the presign route already refuses anything larger, so a bigger
 * value here could never be reached, and a smaller one would accept an upload it then refuses.
 */
export const DEFAULT_IMPORT_MAX_BYTES = 50 * 1024 * 1024
