// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Media library slice — route permissions, integration tier.
 * Real D1: reads need `media:read@*`, writes need `media:organize@*`, and a grant at a seed scope
 * confers nothing. Behaviour behind the gate is covered by the files and folders suites.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { CANONICAL_USERS, createTestHarness, grantCustomRole, trackMediaFile, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const BASE = '/api/media-library'
const CONTENT_PERMISSIONS = ['content:read', 'content:create', 'content:update', 'content:delete'] as const

describe('media-library slice — permissions (real D1)', () => {
  let harness: TestHarness
  let editor: TestClient
  let folderId: string

  const reads = [
    { method: 'GET', path: `${BASE}/files` },
    { method: 'GET', path: `${BASE}/folders` },
  ] as const

  const writes = () => [
    { method: 'POST', path: `${BASE}/files/move`, body: { keys: ['a.png'], folderId } },
    { method: 'PATCH', path: `${BASE}/files/a.png`, body: { displayName: 'Renamed' } },
    { method: 'POST', path: `${BASE}/folders`, body: { name: 'New' } },
    { method: 'PATCH', path: `${BASE}/folders/${folderId}`, body: { name: 'Renamed' } },
    { method: 'DELETE', path: `${BASE}/folders/${folderId}`, body: undefined },
  ] as const

  const send = (route: { method: string; path: string; body?: unknown }) =>
    editor.request(route.path, {
      method: route.method,
      ...(route.body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(route.body) }),
    })

  const library = async () => ({
    folders: (await env.DB.prepare('SELECT id, name FROM media_folders ORDER BY id').all<{ id: string; name: string }>()).results,
    files: (await env.DB.prepare('SELECT key, display_name, folder_id FROM media_objects ORDER BY key').all()).results,
  })

  const forbiddenCode = async (response: Response) => (await response.json<{ error: string }>()).error

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // Custom roles outlive each test in the file's D1 storage frame.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    await env.DB.prepare('DELETE FROM media_objects').run()
    harness = await createTestHarness({
      db: env.DB,
      env: { ENV: 'development', MEDIA_BUCKET: (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    folderId = 'perm-folder'
    await env.DB.prepare('INSERT INTO media_folders (id, parent_id, name, updated_by) VALUES (?, NULL, ?, ?)').bind(folderId, 'Existing', CANONICAL_USERS.admin.id).run()
    await trackMediaFile(env.DB, { key: 'a.png' })
    editor = await harness.asUser('editor')
  })

  it('every route refuses a holder of all content permissions without any media permission with 403 forbidden', async () => {
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, CONTENT_PERMISSIONS)
    const before = await library()

    const responses = await Promise.all([...reads, ...writes()].map(send))

    expect(responses.map((response) => response.status)).toEqual(Array(7).fill(403))
    expect(await Promise.all(responses.map(forbiddenCode))).toEqual(Array(7).fill('forbidden'))
    expect(await library()).toEqual(before)
  })

  it('a media:read holder reads files and folders and every write route answers 403 forbidden', async () => {
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:read'])
    const before = await library()

    const readResponses = await Promise.all(reads.map(send))
    const writeResponses = await Promise.all(writes().map(send))

    expect(readResponses.map((response) => response.status)).toEqual([200, 200])
    expect(writeResponses.map((response) => response.status)).toEqual(Array(5).fill(403))
    expect(await Promise.all(writeResponses.map(forbiddenCode))).toEqual(Array(5).fill('forbidden'))
    expect(await library()).toEqual(before)
  })

  it('a media:organize holder without media:read creates a folder and is refused the two reads', async () => {
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:organize'])

    const created = await send({ method: 'POST', path: `${BASE}/folders`, body: { name: 'New' } })
    const readResponses = await Promise.all(reads.map(send))

    expect(created.status).toBe(201)
    expect(readResponses.map((response) => response.status)).toEqual([403, 403])
    expect(await Promise.all(readResponses.map(forbiddenCode))).toEqual(['forbidden', 'forbidden'])
    expect((await library()).folders.map((folder) => folder.name).sort()).toEqual(['Existing', 'New'])
  })

  it('a holder of media:read and media:organize at a seed scope is refused every route', async () => {
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:read', 'media:organize'], 'posts')
    const before = await library()

    const responses = await Promise.all([...reads, ...writes()].map(send))

    expect(responses.map((response) => response.status)).toEqual(Array(7).fill(403))
    expect(await library()).toEqual(before)
  })
})
