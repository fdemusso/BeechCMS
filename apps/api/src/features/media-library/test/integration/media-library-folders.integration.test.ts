// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Media library slice — folder management, integration tier.
 * Real D1 and R2 (Miniflare). The folder rules are enforced inside single SQL statements, so the race
 * cases here fire concurrent requests and assert the invariant, not an interleaving.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { MAX_MEDIA_FOLDER_DEPTH, MAX_MEDIA_FOLDERS, type MediaFolder } from '@beechcms/core'
import { CANONICAL_USERS, createTestHarness, grantCustomRole, trackMediaFile, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET
const FOLDERS = '/api/media-library/folders'
// PNG signature followed by filler: passes the byte-level check for a declared image/png.
const PNG_BYTES = Uint8Array.from({ length: 64 }, (_, index) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a][index] ?? 7)
const RACE_KEY = '1700000000000-abc123-race.png'

interface ErrorBody { error: string; files?: number; folders?: number }
interface ActivityRow { details: string }

describe('media-library slice — folders (real D1)', () => {
  let harness: TestHarness
  let editor: TestClient

  async function createFolder(name: string, parentId: string | null = null): Promise<string> {
    const response = await editor.post(FOLDERS, { name, parentId })
    return (await response.json<{ id: string }>()).id
  }

  /** Creates a chain of folders, each inside the previous one; returns ids root first. */
  async function createChain(depth: number): Promise<string[]> {
    const ids: string[] = []
    for (let level = 1; level <= depth; level += 1) ids.push(await createFolder(`level-${level}`, ids.at(-1) ?? null))
    return ids
  }

  const folderCount = async () =>
    (await env.DB.prepare('SELECT COUNT(*) AS n FROM media_folders').first<{ n: number }>())?.n

  const parentOf = async (id: string) =>
    (await env.DB.prepare('SELECT parent_id FROM media_folders WHERE id = ?').bind(id).first<{ parent_id: string | null }>())?.parent_id

  const activityRows = async (entityId: string, action: string) =>
    (await env.DB.prepare('SELECT details FROM activity_logs WHERE entity_id = ? AND action = ?').bind(entityId, action).all<ActivityRow>()).results

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // Custom roles outlive each test in the file's D1 storage frame.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    await env.DB.prepare('DELETE FROM media_objects').run()
    await bucket.delete(RACE_KEY)
    harness = await createTestHarness({
      db: env.DB,
      env: { ENV: 'development', MEDIA_BUCKET: bucket },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:read', 'media:organize', 'media:upload'])
    editor = await harness.asUser('editor')
  })

  describe('POST /api/media-library/folders', () => {
    it('creates a root folder with fileCount 0, persists it and logs folder_create', async () => {
      const response = await editor.post(FOLDERS, { name: '  Brand  ' })

      expect(response.status).toBe(201)
      const folder = await response.json<MediaFolder>()
      expect(folder).toMatchObject({ name: 'Brand', parentId: null, fileCount: 0 })
      expect(await folderCount()).toBe(1)
      const activity = await activityRows(folder.id, 'create')
      expect(activity).toHaveLength(1)
      expect(JSON.parse(activity[0].details)).toEqual({ op: 'folder_create', name: 'Brand', parentId: null })
    })

    it('a sibling name differing only in ASCII case answers 409 media_folder_name_taken', async () => {
      await createFolder('Brand')

      const response = await editor.post(FOLDERS, { name: 'BRAND' })

      expect(response.status).toBe(409)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_name_taken')
      expect(await folderCount()).toBe(1)
    })

    it('the same name under another parent answers 201', async () => {
      const parentId = await createFolder('Campaigns')
      await createFolder('Brand')

      const response = await editor.post(FOLDERS, { name: 'Brand', parentId })

      expect(response.status).toBe(201)
      expect(await folderCount()).toBe(3)
    })

    it('two concurrent creates of the same name yield one 201, one 409 and one row', async () => {
      const responses = await Promise.all([editor.post(FOLDERS, { name: 'Brand' }), editor.post(FOLDERS, { name: 'Brand' })])

      expect(responses.map((response) => response.status).sort()).toEqual([201, 409])
      expect(await folderCount()).toBe(1)
    })

    it('empty, 81-character and slash names answer 400 and create nothing', async () => {
      const refused = ['', 'x'.repeat(81), 'a/b']

      for (const name of refused) {
        const response = await editor.post(FOLDERS, { name })

        expect(response.status).toBe(400)
        expect(await response.json<{ error: string; field: string }>()).toEqual({ error: 'media_invalid_request', field: 'name' })
      }
      expect(await folderCount()).toBe(0)
    })

    it('an unknown parentId answers 404 media_folder_not_found', async () => {
      const response = await editor.post(FOLDERS, { name: 'Brand', parentId: 'ghost' })

      expect(response.status).toBe(404)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_not_found')
      expect(await folderCount()).toBe(0)
    })

    it('creating at depth 9 answers 422 media_folder_too_deep', async () => {
      const chain = await createChain(MAX_MEDIA_FOLDER_DEPTH)

      const response = await editor.post(FOLDERS, { name: 'one-too-deep', parentId: chain.at(-1) })

      expect(response.status).toBe(422)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_too_deep')
      expect(await folderCount()).toBe(MAX_MEDIA_FOLDER_DEPTH)
    })

    it('with the maximum number of folders present a create answers 409 media_folder_limit_reached', async () => {
      // Direct SQL: 1000 creates through the route would dominate the run, and the table is structural.
      const insert = env.DB.prepare('INSERT INTO media_folders (id, parent_id, name, updated_by) VALUES (?, NULL, ?, ?)')
      await env.DB.batch(
        Array.from({ length: MAX_MEDIA_FOLDERS }, (_, index) => insert.bind(`bulk-folder-${index}`, `bulk ${index}`, CANONICAL_USERS.editor.id)),
      )

      const response = await editor.post(FOLDERS, { name: 'one-too-many' })

      expect(response.status).toBe(409)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_limit_reached')
      expect(await folderCount()).toBe(MAX_MEDIA_FOLDERS)
    })
  })

  describe('GET /api/media-library/folders', () => {
    it('returns the flat list with parentId and direct-only fileCount', async () => {
      const parentId = await createFolder('Brand')
      const childId = await createFolder('Logos', parentId)
      await trackMediaFile(env.DB, { key: 'a.png', folderId: parentId })
      await trackMediaFile(env.DB, { key: 'b.png', folderId: childId })
      await trackMediaFile(env.DB, { key: 'c.png', folderId: childId })

      const response = await editor.get(FOLDERS)

      expect(response.status).toBe(200)
      const { folders } = await response.json<{ folders: MediaFolder[] }>()
      expect(folders.map(({ name, parentId: parent, fileCount }) => ({ name, parent, fileCount }))).toEqual([
        { name: 'Brand', parent: null, fileCount: 1 },
        { name: 'Logos', parent: parentId, fileCount: 2 },
      ])
    })
  })

  describe('PATCH /api/media-library/folders/:folderId', () => {
    it('renames a folder and logs folder_update', async () => {
      const folderId = await createFolder('Brand')

      const response = await editor.patch(`${FOLDERS}/${folderId}`, { name: 'Identity' })

      expect(response.status).toBe(200)
      expect(await response.json<MediaFolder>()).toMatchObject({ id: folderId, name: 'Identity' })
      const row = await env.DB.prepare('SELECT name FROM media_folders WHERE id = ?').bind(folderId).first<{ name: string }>()
      expect(row?.name).toBe('Identity')
      expect(await activityRows(folderId, 'update')).toHaveLength(1)
    })

    it('a rename onto a sibling name answers 409 media_folder_name_taken', async () => {
      await createFolder('Brand')
      const otherId = await createFolder('Press')

      const response = await editor.patch(`${FOLDERS}/${otherId}`, { name: 'brand' })

      expect(response.status).toBe(409)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_name_taken')
      const row = await env.DB.prepare('SELECT name FROM media_folders WHERE id = ?').bind(otherId).first<{ name: string }>()
      expect(row?.name).toBe('Press')
    })

    it('moving a folder into itself or into its descendant answers 422 media_folder_cycle and keeps the parent', async () => {
      const [rootId, childId, grandchildId] = await createChain(3)

      for (const targetId of [rootId, childId, grandchildId]) {
        const response = await editor.patch(`${FOLDERS}/${rootId}`, { parentId: targetId })

        expect(response.status).toBe(422)
        expect((await response.json<ErrorBody>()).error).toBe('media_folder_cycle')
      }
      expect(await parentOf(rootId)).toBeNull()
    })

    it('moving a subtree so its deepest folder would exceed depth 8 answers 422 media_folder_too_deep', async () => {
      const chain = await createChain(MAX_MEDIA_FOLDER_DEPTH - 1)
      const subtreeRootId = await createFolder('subtree')
      await createFolder('subtree-leaf', subtreeRootId)

      const response = await editor.patch(`${FOLDERS}/${subtreeRootId}`, { parentId: chain.at(-1) })

      expect(response.status).toBe(422)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_too_deep')
      expect(await parentOf(subtreeRootId)).toBeNull()
    })

    it('a patch to the current parent and name answers 200 with the row unchanged', async () => {
      const parentId = await createFolder('Brand')
      const folderId = await createFolder('Logos', parentId)

      const response = await editor.patch(`${FOLDERS}/${folderId}`, { name: 'Logos', parentId })

      expect(response.status).toBe(200)
      expect(await response.json<MediaFolder>()).toMatchObject({ id: folderId, name: 'Logos', parentId })
      expect(await parentOf(folderId)).toBe(parentId)
    })

    it('an empty body answers 400 media_invalid_request', async () => {
      const folderId = await createFolder('Brand')

      const response = await editor.patch(`${FOLDERS}/${folderId}`, {})

      expect(response.status).toBe(400)
      expect((await response.json<ErrorBody>()).error).toBe('media_invalid_request')
    })

    it('renaming and moving a folder leaves every contained file key and folder_id unchanged', async () => {
      const folderId = await createFolder('Brand')
      const targetId = await createFolder('Archive')
      await trackMediaFile(env.DB, { key: 'inside.png', folderId })

      const response = await editor.patch(`${FOLDERS}/${folderId}`, { name: 'Identity', parentId: targetId })

      expect(response.status).toBe(200)
      const row = await env.DB.prepare('SELECT key, folder_id FROM media_objects').first<{ key: string; folder_id: string }>()
      expect(row).toEqual({ key: 'inside.png', folder_id: folderId })
    })
  })

  describe('DELETE /api/media-library/folders/:folderId', () => {
    it('deletes an empty folder with 204 and logs folder_delete', async () => {
      const folderId = await createFolder('Brand')

      const response = await editor.delete(`${FOLDERS}/${folderId}`)

      expect(response.status).toBe(204)
      expect(await folderCount()).toBe(0)
      const activity = await activityRows(folderId, 'delete')
      expect(activity).toHaveLength(1)
      expect(JSON.parse(activity[0].details)).toEqual({ op: 'folder_delete', name: 'Brand' })
    })

    it('a folder holding one file and one subfolder answers 409 media_folder_not_empty and stays', async () => {
      const folderId = await createFolder('Brand')
      await createFolder('Logos', folderId)
      await trackMediaFile(env.DB, { key: 'a.png', folderId })

      const response = await editor.delete(`${FOLDERS}/${folderId}`)

      expect(response.status).toBe(409)
      expect(await response.json<ErrorBody>()).toEqual({ error: 'media_folder_not_empty', files: 1, folders: 1 })
      expect(await folderCount()).toBe(2)
    })

    it('an unknown folder answers 404 media_folder_not_found', async () => {
      const response = await editor.delete(`${FOLDERS}/ghost`)

      expect(response.status).toBe(404)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_not_found')
    })

    it('a delete racing a confirm into the same folder never leaves a file pointing at a missing folder', async () => {
      // Regression guard for "the file wins": the delete's emptiness check and the confirm's folder
      // check are each part of their own statement, so the pair can never orphan a row.
      const folderId = await createFolder('Brand')
      await bucket.put(RACE_KEY, PNG_BYTES, { httpMetadata: { contentType: 'image/png' } })

      const responses = await Promise.all([
        editor.delete(`${FOLDERS}/${folderId}`),
        editor.post('/api/upload/confirm', { key: RACE_KEY, folderId }),
      ])

      expect(responses.map((response) => response.status).every((status) => [200, 204, 404, 409].includes(status))).toBe(true)
      const dangling = await env.DB
        .prepare('SELECT COUNT(*) AS n FROM media_objects WHERE folder_id IS NOT NULL AND folder_id NOT IN (SELECT id FROM media_folders)')
        .first<{ n: number }>()
      expect(dangling?.n).toBe(0)
    })
  })
})
