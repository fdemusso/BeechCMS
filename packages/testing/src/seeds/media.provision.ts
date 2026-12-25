// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />

import type { TestClient } from '../client/test-client'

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

/** Public URL under which a tracked file is stored in entry fields, templates and avatars. */
export function localMediaUrl(key: string): string {
  return `http://localhost/api/media/${key}`
}

async function expectSuccess(response: Response, action: string): Promise<void> {
  if (response.ok) return
  throw new Error(`${action} returned ${response.status}: ${await response.text()}`)
}

/** Creates an entry through the real route and returns its id. */
export async function createEntryWith(client: TestClient, seedSlug: string, body: Record<string, unknown>): Promise<string> {
  const response = await client.post(`/api/content/${seedSlug}`, body)
  await expectSuccess(response, 'content create')
  return (await response.json<{ id: string }>()).id
}

/** Saves the unpublished draft of an entry through the real route. */
export async function saveDraftWith(client: TestClient, seedSlug: string, entryId: string, body: Record<string, unknown>): Promise<void> {
  await expectSuccess(await client.put(`/api/content/${seedSlug}/${entryId}/draft`, body), 'draft save')
}

/** Creates an entry template through the real route and returns its id. */
export async function createEntryTemplateWith(
  client: TestClient,
  seedSlug: string,
  name: string,
  values: Record<string, unknown>,
): Promise<string> {
  const response = await client.post(`/api/content/${seedSlug}/entry-templates`, { name, values })
  await expectSuccess(response, 'entry template create')
  return (await response.json<{ id: string }>()).id
}

/** Sets the profile picture of the client's user to a tracked file. */
export async function setAvatar(client: TestClient, key: string): Promise<void> {
  await expectSuccess(await client.put('/api/settings/avatar', { avatarUrl: localMediaUrl(key) }), 'avatar save')
}
