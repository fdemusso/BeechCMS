// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />

export interface TrackedMediaFile {
  key: string
  filename?: string
  mimeType?: string
  sizeBytes?: number
  uploadedBy?: string
  createdAt?: number
  folderId?: string | null
  displayName?: string | null
}

/**
 * Inserts one `media_objects` row. Direct SQL because the table is structural and a test needs
 * control over `created_at`, size and MIME, which confirm cannot give it.
 */
export async function trackMediaFile(db: D1Database, row: TrackedMediaFile): Promise<void> {
  await db
    .prepare(
      'INSERT INTO media_objects (key, filename, mime_type, size_bytes, uploaded_by, created_at, folder_id, display_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      row.key,
      row.filename ?? row.key,
      row.mimeType ?? 'image/png',
      row.sizeBytes ?? 16,
      row.uploadedBy ?? '',
      row.createdAt ?? 100,
      row.folderId ?? null,
      row.displayName ?? null,
    )
    .run()
}

/** Empties every folder; D1 is isolated per test file, not per test. */
export async function resetMediaLibrary(db: D1Database): Promise<void> {
  try {
    await db.prepare('UPDATE media_objects SET folder_id = NULL').run()
    await db.prepare('DELETE FROM media_folders').run()
  } catch {
    // Database migrated before 0053 (no media_folders table): nothing to clear.
  }
}
