// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Media library slice — file listing, rename and move, integration tier.
 * Real D1 and R2 (Miniflare). Files are tracked with direct SQL because `media_objects` is a structural
 * table and controlled `created_at`, size and MIME cannot come through confirm.
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { ARCHIVE_MIME_TYPES, type MediaLibraryFile } from '@beechcms/core'
import { CANONICAL_USERS, createTestHarness, grantCustomRole, trackMediaFile, type TestClient, type TestHarness } from '@beechcms/testing'
import { createBeechApp } from '../../../../factory'
import { __resetSeedRegistryCache } from '../../../../shared/services/cache/seed-registry-cache'

const bucket = (env as unknown as { MEDIA_BUCKET: R2Bucket }).MEDIA_BUCKET
const FILES = '/api/media-library/files'

interface FilesPage { items: MediaLibraryFile[]; nextCursor: string | null }
interface ErrorBody { error: string; field?: string; keys?: string[] }
interface ActivityRow { action: string; details: string }

describe('media-library slice — files (real D1)', () => {
  let harness: TestHarness
  let editor: TestClient

  async function createFolder(name: string, parentId: string | null = null): Promise<string> {
    const response = await editor.post('/api/media-library/folders', { name, parentId })
    return (await response.json<{ id: string }>()).id
  }

  async function listKeys(query: string): Promise<string[]> {
    const page = await (await editor.get(`${FILES}?${query}`)).json<FilesPage>()
    return page.items.map((item) => item.key)
  }

  async function readAllPages(query: string, limit: number): Promise<string[]> {
    const keys: string[] = []
    let cursor: string | null = null
    do {
      const cursorQuery: string = cursor === null ? '' : `&cursor=${cursor}`
      const page: FilesPage = await (await editor.get(`${FILES}?${query}&limit=${limit}${cursorQuery}`)).json<FilesPage>()
      keys.push(...page.items.map((item) => item.key))
      cursor = page.nextCursor
    } while (cursor !== null)
    return keys
  }

  const fileRow = (key: string) =>
    env.DB.prepare('SELECT key, filename, display_name, folder_id FROM media_objects WHERE key = ?')
      .bind(key)
      .first<{ key: string; filename: string; display_name: string | null; folder_id: string | null }>()

  const activityRows = async (entityId: string, action: string) =>
    (await env.DB.prepare('SELECT action, details FROM activity_logs WHERE entity_id = ? AND action = ?').bind(entityId, action).all<ActivityRow>()).results

  beforeEach(async () => {
    __resetSeedRegistryCache()
    // Custom roles outlive each test in the file's D1 storage frame.
    await env.DB.prepare('DELETE FROM roles WHERE is_system = 0').run()
    await env.DB.prepare('DELETE FROM media_objects').run()
    harness = await createTestHarness({
      db: env.DB,
      env: { ENV: 'development', MEDIA_BUCKET: bucket },
      createApp: (authProviders) => createBeechApp({ seeds: [], authProviders }),
    })
    await grantCustomRole(env.DB, CANONICAL_USERS.editor.id, ['media:read', 'media:organize'])
    editor = await harness.asUser('editor')
  })

  describe('GET /api/media-library/files', () => {
    it('lists only root files, newest first, with name, type, url and an empty folderPath', async () => {
      const folderId = await createFolder('Brand')
      await trackMediaFile(env.DB, { key: 'old.png', createdAt: 100 })
      await trackMediaFile(env.DB, { key: 'new.png', createdAt: 200, displayName: 'Fresh' })
      await trackMediaFile(env.DB, { key: 'inside.png', createdAt: 300, folderId })

      const response = await editor.get(FILES)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['new.png', 'old.png'])
      expect(page.items[0]).toMatchObject({ name: 'Fresh', displayName: 'Fresh', filename: 'new.png', type: 'image', folderId: null, folderPath: [] })
      expect(page.items[0].url).toContain('/api/media/new.png')
      expect(page.nextCursor).toBeNull()
    })

    it('lists only the direct files of a folder, each with its folderPath', async () => {
      const parentId = await createFolder('Brand')
      const childId = await createFolder('Logos', parentId)
      await trackMediaFile(env.DB, { key: 'logo.png', folderId: childId })
      await trackMediaFile(env.DB, { key: 'parent-level.png', folderId: parentId })

      const response = await editor.get(`${FILES}?folder=${childId}`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['logo.png'])
      expect(page.items[0].folderPath).toEqual([{ id: parentId, name: 'Brand' }, { id: childId, name: 'Logos' }])
    })

    it('answers 404 media_folder_not_found for an unknown folder', async () => {
      const response = await editor.get(`${FILES}?folder=ghost`)

      expect(response.status).toBe(404)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_not_found')
    })

    it('every sort and order read two at a time yields the unbounded sequence, ties broken by key', async () => {
      const fixtures = [
        { key: 'a.png', createdAt: 100, sizeBytes: 10, displayName: 'Beta' },
        { key: 'b.png', createdAt: 100, sizeBytes: 10, displayName: 'beta' },
        { key: 'c.png', createdAt: 200, sizeBytes: 20, displayName: 'alpha' },
        { key: 'd.png', createdAt: 200, sizeBytes: 20, displayName: null },
        { key: 'e.png', createdAt: 300, sizeBytes: 30, displayName: 'Gamma' },
        { key: 'f.png', createdAt: 300, sizeBytes: 30, displayName: 'gamma' },
        { key: 'g.png', createdAt: 300, sizeBytes: 30, displayName: null },
      ]
      for (const fixture of fixtures) await trackMediaFile(env.DB, fixture)
      const sortValue = {
        date: (fixture: (typeof fixtures)[number]) => fixture.createdAt,
        size: (fixture: (typeof fixtures)[number]) => fixture.sizeBytes,
        name: (fixture: (typeof fixtures)[number]) => (fixture.displayName ?? fixture.key).toLowerCase(),
      }
      const expectedKeys = (sort: keyof typeof sortValue, order: 'asc' | 'desc') => {
        const direction = order === 'asc' ? 1 : -1
        return [...fixtures]
          .sort((left, right) => {
            const leftValue = sortValue[sort](left)
            const rightValue = sortValue[sort](right)
            if (leftValue !== rightValue) return (leftValue < rightValue ? -1 : 1) * direction
            return (left.key < right.key ? -1 : 1) * direction
          })
          .map((fixture) => fixture.key)
      }

      for (const sort of ['date', 'name', 'size'] as const) {
        for (const order of ['asc', 'desc'] as const) {
          const unbounded = await listKeys(`sort=${sort}&order=${order}&limit=100`)
          const paged = await readAllPages(`sort=${sort}&order=${order}`, 2)

          expect(unbounded).toEqual(expectedKeys(sort, order))
          expect(paged).toEqual(unbounded)
        }
      }
    })

    it('a file inserted ahead of the cursor between two pages is neither repeated nor makes a file skip', async () => {
      for (const [index, key] of ['a.png', 'b.png', 'c.png', 'd.png'].entries()) {
        await trackMediaFile(env.DB, { key, createdAt: 100 + index })
      }
      const firstPage = await (await editor.get(`${FILES}?limit=2`)).json<FilesPage>()
      await trackMediaFile(env.DB, { key: 'late.png', createdAt: 900 })

      const response = await editor.get(`${FILES}?limit=2&cursor=${firstPage.nextCursor}`)

      expect(response.status).toBe(200)
      const secondPage = await response.json<FilesPage>()
      expect(firstPage.items.map((item) => item.key)).toEqual(['d.png', 'c.png'])
      expect(secondPage.items.map((item) => item.key)).toEqual(['b.png', 'a.png'])
    })

    it('q matches display name and file name case-insensitively across every folder and returns each folderPath', async () => {
      const folderId = await createFolder('Campaigns')
      await trackMediaFile(env.DB, { key: 'k1.png', filename: 'Summer-BRAND.png' })
      await trackMediaFile(env.DB, { key: 'k2.png', filename: 'other.png', displayName: 'brand kit', folderId })
      await trackMediaFile(env.DB, { key: 'k3.png', filename: 'unrelated.png' })

      const response = await editor.get(`${FILES}?q=BrAnD&folder=${folderId}&sort=name`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['k2.png', 'k1.png'])
      expect(page.items.map((item) => item.folderPath)).toEqual([[{ id: folderId, name: 'Campaigns' }], []])
    })

    it('q containing % or _ matches those characters literally', async () => {
      await trackMediaFile(env.DB, { key: 'k1.png', filename: 'a%b.png' })
      await trackMediaFile(env.DB, { key: 'k2.png', filename: 'a_b.png' })
      await trackMediaFile(env.DB, { key: 'k3.png', filename: 'axb.png' })

      const percent = await listKeys(`q=${encodeURIComponent('a%b')}`)
      const underscore = await listKeys(`q=${encodeURIComponent('a_b')}`)

      expect(percent).toEqual(['k1.png'])
      expect(underscore).toEqual(['k2.png'])
    })

    it('type returns exactly the files of each type and other returns the archive', async () => {
      const fixtures = [
        { key: 'photo.png', mimeType: 'image/png', type: 'image' },
        { key: 'shouted.png', mimeType: 'IMAGE/PNG; charset=binary', type: 'image' },
        { key: 'clip.mp4', mimeType: 'video/mp4', type: 'video' },
        { key: 'song.mp3', mimeType: 'audio/mpeg', type: 'audio' },
        { key: 'paper.pdf', mimeType: 'application/pdf', type: 'document' },
        { key: 'bundle.zip', mimeType: ARCHIVE_MIME_TYPES[0], type: 'other' },
      ]
      for (const fixture of fixtures) await trackMediaFile(env.DB, fixture)

      for (const type of ['image', 'video', 'audio', 'document', 'other']) {
        const keys = await listKeys(`type=${type}&sort=name`)

        expect(keys).toEqual(fixtures.filter((fixture) => fixture.type === type).map((fixture) => fixture.key).sort())
      }
    })

    it('type with no folder lists the images of the root and of a nested folder, each with its folderPath', async () => {
      const parentId = await createFolder('Brand')
      const childId = await createFolder('Logos', parentId)
      await trackMediaFile(env.DB, { key: 'a-root.png', mimeType: 'image/png' })
      await trackMediaFile(env.DB, { key: 'b-nested.png', mimeType: 'image/png', folderId: childId })
      await trackMediaFile(env.DB, { key: 'c-paper.pdf', mimeType: 'application/pdf', folderId: childId })

      const response = await editor.get(`${FILES}?type=image&sort=name`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['a-root.png', 'b-nested.png'])
      expect(page.items.map((item) => item.folderPath)).toEqual([[], [{ id: parentId, name: 'Brand' }, { id: childId, name: 'Logos' }]])
    })

    it('type with an unknown folder answers 200 with the same items because the folder is ignored', async () => {
      const folderId = await createFolder('Brand')
      await trackMediaFile(env.DB, { key: 'a-root.png', mimeType: 'image/png' })
      await trackMediaFile(env.DB, { key: 'b-nested.png', mimeType: 'image/png', folderId })

      const response = await editor.get(`${FILES}?type=image&folder=ghost&sort=name`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['a-root.png', 'b-nested.png'])
    })

    // Regression guard: with `folder=all` and no other filter, `filterConditions` returns no condition,
    // and `listFiles` must still build a valid WHERE instead of `WHERE  ORDER BY`.
    it('folder=all lists the files of the root and of a nested folder in one sequence, each with its folderPath', async () => {
      const parentId = await createFolder('Brand')
      const childId = await createFolder('Logos', parentId)
      await trackMediaFile(env.DB, { key: 'a-root.png' })
      await trackMediaFile(env.DB, { key: 'b-brand.png', folderId: parentId })
      await trackMediaFile(env.DB, { key: 'c-logo.png', folderId: childId })

      const response = await editor.get(`${FILES}?folder=all&sort=name`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['a-root.png', 'b-brand.png', 'c-logo.png'])
      expect(page.items.map((item) => item.folderPath)).toEqual([
        [],
        [{ id: parentId, name: 'Brand' }],
        [{ id: parentId, name: 'Brand' }, { id: childId, name: 'Logos' }],
      ])
    })

    it('folder=all read two at a time by size yields every file of every folder once, largest first', async () => {
      const brandId = await createFolder('Brand')
      const logosId = await createFolder('Logos')
      const fixtures = [
        { key: 'a.png', sizeBytes: 10 },
        { key: 'b.png', sizeBytes: 50, folderId: brandId },
        { key: 'c.png', sizeBytes: 30, folderId: logosId },
        { key: 'd.png', sizeBytes: 40 },
        { key: 'e.png', sizeBytes: 20, folderId: brandId },
        { key: 'f.png', sizeBytes: 60, folderId: logosId },
      ]
      for (const fixture of fixtures) await trackMediaFile(env.DB, fixture)

      const keys = await readAllPages('folder=all&sort=size', 2)

      expect(keys).toEqual([...fixtures].sort((left, right) => right.sizeBytes - left.sizeBytes).map((fixture) => fixture.key))
    })

    it('folder=all with q equals q alone', async () => {
      const folderId = await createFolder('Campaigns')
      await trackMediaFile(env.DB, { key: 'k1.png', filename: 'Summer-BRAND.png' })
      await trackMediaFile(env.DB, { key: 'k2.png', filename: 'other.png', displayName: 'brand kit', folderId })
      await trackMediaFile(env.DB, { key: 'k3.png', filename: 'unrelated.png' })

      const withAll = await listKeys('folder=all&q=brand&sort=name')
      const searchAlone = await listKeys('q=brand&sort=name')

      expect(withAll).toEqual(['k2.png', 'k1.png'])
      expect(withAll).toEqual(searchAlone)
    })

    it('folder=ALL answers 404 media_folder_not_found because only the lowercase value is reserved', async () => {
      const response = await editor.get(`${FILES}?folder=ALL`)

      expect(response.status).toBe(404)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_not_found')
    })

    // Regression guard: `type` now makes the listing span folders, and so does `allFolders`, so the folder
    // condition must stay for the unfiltered path or every folder would list the files of all the others.
    it('folder without type still lists only the direct files of that folder', async () => {
      const folderId = await createFolder('Brand')
      await trackMediaFile(env.DB, { key: 'root.png', mimeType: 'image/png' })
      await trackMediaFile(env.DB, { key: 'inside.png', mimeType: 'image/png', folderId })
      await trackMediaFile(env.DB, { key: 'inside.pdf', mimeType: 'application/pdf', folderId })

      const response = await editor.get(`${FILES}?folder=${folderId}&sort=name`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['inside.pdf', 'inside.png'])
    })

    // Regression guard: `acceptType` must stay out of the folder condition's trigger, or a picker
    // listing would span every folder the way `type` does.
    it("accept=image in a folder lists only that folder's images", async () => {
      const folderId = await createFolder('Brand')
      await trackMediaFile(env.DB, { key: 'root.png', mimeType: 'image/png' })
      await trackMediaFile(env.DB, { key: 'inside.png', mimeType: 'image/png', folderId })
      await trackMediaFile(env.DB, { key: 'inside.pdf', mimeType: 'application/pdf', folderId })

      const response = await editor.get(`${FILES}?folder=${folderId}&accept=image`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['inside.png'])
    })

    it('accept=document with folder=all lists the documents of every folder', async () => {
      const folderId = await createFolder('Brand')
      await trackMediaFile(env.DB, { key: 'a-root.pdf', mimeType: 'application/pdf' })
      await trackMediaFile(env.DB, { key: 'b-inside.pdf', mimeType: 'application/pdf', folderId })
      await trackMediaFile(env.DB, { key: 'c-photo.png', mimeType: 'image/png' })

      const response = await editor.get(`${FILES}?folder=all&accept=document&sort=name`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['a-root.pdf', 'b-inside.pdf'])
    })

    it('maxBytes lists files up to and including the limit and none above', async () => {
      await trackMediaFile(env.DB, { key: 'small.png', sizeBytes: 10 })
      await trackMediaFile(env.DB, { key: 'exact.png', sizeBytes: 20 })
      await trackMediaFile(env.DB, { key: 'large.png', sizeBytes: 21 })

      const response = await editor.get(`${FILES}?maxBytes=20&sort=name`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items.map((item) => item.key)).toEqual(['exact.png', 'small.png'])
    })

    it('maxBytes read two at a time by size yields every eligible file once', async () => {
      const fixtures = [10, 20, 30, 40, 50].map((sizeBytes) => ({ key: `f${sizeBytes}.png`, sizeBytes }))
      for (const fixture of fixtures) await trackMediaFile(env.DB, fixture)

      const keys = await readAllPages('maxBytes=40&sort=size', 2)

      expect(keys).toEqual(['f40.png', 'f30.png', 'f20.png', 'f10.png'])
    })

    it('type=document with accept=image returns no file', async () => {
      await trackMediaFile(env.DB, { key: 'photo.png', mimeType: 'image/png' })
      await trackMediaFile(env.DB, { key: 'paper.pdf', mimeType: 'application/pdf' })

      const response = await editor.get(`${FILES}?type=document&accept=image`)

      expect(response.status).toBe(200)
      const page = await response.json<FilesPage>()
      expect(page.items).toEqual([])
    })

    it('an unknown folder with accept still answers 404 media_folder_not_found', async () => {
      const response = await editor.get(`${FILES}?folder=ghost&accept=image`)

      expect(response.status).toBe(404)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_not_found')
    })

    it('an invalid accept or maxBytes=0 answers 400 media_invalid_request naming the field', async () => {
      const invalidAccept = await editor.get(`${FILES}?accept=video`)
      const zeroBytes = await editor.get(`${FILES}?maxBytes=0`)

      expect([invalidAccept.status, zeroBytes.status]).toEqual([400, 400])
      expect(await invalidAccept.json<ErrorBody>()).toEqual({ error: 'media_invalid_request', field: 'accept' })
      expect(await zeroBytes.json<ErrorBody>()).toEqual({ error: 'media_invalid_request', field: 'maxBytes' })
    })

    it('a cursor minted for another sort and a malformed cursor answer 400 media_invalid_request on cursor', async () => {
      await trackMediaFile(env.DB, { key: 'a.png' })
      await trackMediaFile(env.DB, { key: 'b.png', createdAt: 200 })
      const { nextCursor } = await (await editor.get(`${FILES}?limit=1`)).json<FilesPage>()

      const otherSort = await editor.get(`${FILES}?limit=1&sort=size&cursor=${nextCursor}`)
      const malformed = await editor.get(`${FILES}?cursor=garbage!!`)

      expect([otherSort.status, malformed.status]).toEqual([400, 400])
      expect(await otherSort.json<ErrorBody>()).toEqual({ error: 'media_invalid_request', field: 'cursor' })
      expect(await malformed.json<ErrorBody>()).toEqual({ error: 'media_invalid_request', field: 'cursor' })
    })

    it('limit=101 answers 400 media_invalid_request on limit', async () => {
      const response = await editor.get(`${FILES}?limit=101`)

      expect(response.status).toBe(400)
      expect(await response.json<ErrorBody>()).toEqual({ error: 'media_invalid_request', field: 'limit' })
    })
  })

  describe('PATCH /api/media-library/files/:key', () => {
    it('sets the display name without touching key, filename or url, and logs a rename', async () => {
      await trackMediaFile(env.DB, { key: 'photo.png', filename: 'photo.png' })
      const before = await (await editor.get(FILES)).json<FilesPage>()

      const response = await editor.patch(`${FILES}/photo.png`, { displayName: '  Hero shot  ' })

      expect(response.status).toBe(200)
      const file = await response.json<MediaLibraryFile>()
      expect(file).toMatchObject({ key: 'photo.png', filename: 'photo.png', name: 'Hero shot', displayName: 'Hero shot' })
      expect(file.url).toBe(before.items[0].url)
      expect(await fileRow('photo.png')).toMatchObject({ display_name: 'Hero shot', filename: 'photo.png' })
      const activity = await activityRows('photo.png', 'update')
      expect(activity).toHaveLength(1)
      expect(JSON.parse(activity[0].details)).toEqual({ op: 'rename', name: 'Hero shot', previous: 'photo.png' })
    })

    it('displayName null resets name to the file name', async () => {
      await trackMediaFile(env.DB, { key: 'photo.png', displayName: 'Hero shot' })

      const response = await editor.patch(`${FILES}/photo.png`, { displayName: null })

      expect(response.status).toBe(200)
      expect(await response.json<MediaLibraryFile>()).toMatchObject({ name: 'photo.png', displayName: null })
      expect((await fileRow('photo.png'))?.display_name).toBeNull()
    })

    it('256 characters answer 400 and leave the row unchanged', async () => {
      await trackMediaFile(env.DB, { key: 'photo.png', displayName: 'Keep me' })

      const response = await editor.patch(`${FILES}/photo.png`, { displayName: 'x'.repeat(256) })

      expect(response.status).toBe(400)
      expect(await response.json<ErrorBody>()).toEqual({ error: 'media_invalid_request', field: 'displayName' })
      expect((await fileRow('photo.png'))?.display_name).toBe('Keep me')
    })

    it('an untracked key answers 404 media_file_not_found', async () => {
      const response = await editor.patch(`${FILES}/ghost.png`, { displayName: 'Nope' })

      expect(response.status).toBe(404)
      expect((await response.json<ErrorBody>()).error).toBe('media_file_not_found')
      expect(await fileRow('ghost.png')).toBeNull()
    })
  })

  describe('POST /api/media-library/files/move', () => {
    it('moves every listed file, counts them and logs one bulk_update with the count', async () => {
      const folderId = await createFolder('Brand')
      await trackMediaFile(env.DB, { key: 'a.png' })
      await trackMediaFile(env.DB, { key: 'b.png' })

      const response = await editor.post(`${FILES}/move`, { keys: ['a.png', 'b.png'], folderId })

      expect(response.status).toBe(200)
      expect(await response.json<{ moved: number }>()).toEqual({ moved: 2 })
      expect((await fileRow('a.png'))?.folder_id).toBe(folderId)
      expect((await fileRow('b.png'))?.folder_id).toBe(folderId)
      const activity = await activityRows(folderId, 'bulk_update')
      expect(activity).toHaveLength(1)
      expect(JSON.parse(activity[0].details)).toEqual({ op: 'move', count: 2, folderId, name: 'Brand' })
    })

    it('one untracked key answers 404 with that key and moves none of the others', async () => {
      const folderId = await createFolder('Brand')
      await trackMediaFile(env.DB, { key: 'a.png' })

      const response = await editor.post(`${FILES}/move`, { keys: ['a.png', 'ghost.png'], folderId })

      expect(response.status).toBe(404)
      expect(await response.json<ErrorBody>()).toEqual({ error: 'media_file_not_found', keys: ['ghost.png'] })
      expect((await fileRow('a.png'))?.folder_id).toBeNull()
    })

    it('an unknown folder answers 404 media_folder_not_found and moves nothing', async () => {
      await trackMediaFile(env.DB, { key: 'a.png' })

      const response = await editor.post(`${FILES}/move`, { keys: ['a.png'], folderId: 'ghost' })

      expect(response.status).toBe(404)
      expect((await response.json<ErrorBody>()).error).toBe('media_folder_not_found')
      expect((await fileRow('a.png'))?.folder_id).toBeNull()
    })

    it('a move into the current folder answers 200 moved 0 and writes no activity row', async () => {
      const folderId = await createFolder('Brand')
      await trackMediaFile(env.DB, { key: 'a.png', folderId })

      const response = await editor.post(`${FILES}/move`, { keys: ['a.png'], folderId })

      expect(response.status).toBe(200)
      expect(await response.json<{ moved: number }>()).toEqual({ moved: 0 })
      expect(await activityRows(folderId, 'bulk_update')).toHaveLength(0)
    })
  })

  it('after a rename and a move the listed URL still serves the same bytes', async () => {
    // Regression guard for brief rule 2: the library never changes a key or a stored object.
    const bytes = Uint8Array.from({ length: 32 }, (_, index) => index)
    await bucket.put('stable.png', bytes, { httpMetadata: { contentType: 'image/png' } })
    await trackMediaFile(env.DB, { key: 'stable.png' })
    const folderId = await createFolder('Brand')
    await editor.patch(`${FILES}/stable.png`, { displayName: 'Renamed' })
    await editor.post(`${FILES}/move`, { keys: ['stable.png'], folderId })

    // Nothing public references the file, so only the signed URL of the listing may read it.
    const listed = await editor.get(`${FILES}?folder=${folderId}`)
    const { items } = await listed.json<FilesPage>()
    const signedUrl = new URL(items[0].url, 'http://localhost')

    const response = await harness.anonymous().get(`${signedUrl.pathname}${signedUrl.search}`)

    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
    expect(await fileRow('stable.png')).toMatchObject({ key: 'stable.png', display_name: 'Renamed', folder_id: folderId })
  })
})
