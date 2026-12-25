// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ApiError } from "@/lib/http/api-error"
import {
  createMediaFolder,
  deleteMediaFiles,
  deleteMediaFolder,
  fetchMediaFileUsage,
  fetchMediaFiles,
  fetchMediaFolders,
  lookupMediaFiles,
  moveMediaFiles,
  renameMediaFile,
  updateMediaFolder,
} from "../../api/media-library.api"
import { mediaErrorCode } from "../../lib/media-error"
import { DEFAULT_MEDIA_LIBRARY_LOCATION } from "../../lib/media-library-location"

const FOLDER_ID = "7d1c2b3a-4e5f-4a6b-8c9d-0e1f2a3b4c5d"
const PARENT_ID = "0b8f6e4d-2a1c-4d3e-9f5a-7c6b5a4d3e2f"
const FILE_KEY = "1700000000-ab12cd34-photo.png"

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

describe("media library api", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe("fetchMediaFiles", () => {
    it("requests the root listing with folder, sort, order and limit for the default location", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { items: [], nextCursor: null, unused: null }))

      const page = await fetchMediaFiles(DEFAULT_MEDIA_LIBRARY_LOCATION, null)

      expect(page.items).toEqual([])
      expect(String(fetchMock.mock.calls[0][0])).toBe("/api/media-library/files?folder=root&sort=date&order=desc&limit=50")
    })

    it("sends accept and maxBytes for a constraint and omits accept for any", async () => {
      fetchMock.mockImplementation(async () => json(200, { items: [], nextCursor: null, unused: null }))
      const constraints = [
        { accept: "image", maxBytes: 5242880 },
        { accept: "any", maxBytes: 1024 },
      ] as const

      for (const constraint of constraints) await fetchMediaFiles(DEFAULT_MEDIA_LIBRARY_LOCATION, null, constraint)

      const queries = fetchMock.mock.calls.map(([url]) => new URL(String(url), "http://localhost").searchParams)
      expect(queries[0].get("accept")).toBe("image")
      expect(queries[0].get("maxBytes")).toBe("5242880")
      expect(queries[1].has("accept")).toBe(false)
      expect(queries[1].get("maxBytes")).toBe("1024")
    })

    it("sends folder=all for an All files location", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { items: [], nextCursor: null, unused: null }))
      const location = { ...DEFAULT_MEDIA_LIBRARY_LOCATION, allFolders: true }

      await fetchMediaFiles(location, null)

      expect(String(fetchMock.mock.calls[0][0])).toBe("/api/media-library/files?folder=all&sort=date&order=desc&limit=50")
    })

    it("adds q, type and cursor only when they are set", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { items: [], nextCursor: null, unused: null }))
      const location = { ...DEFAULT_MEDIA_LIBRARY_LOCATION, folderId: FOLDER_ID, search: "logo", type: "image" as const }

      await fetchMediaFiles(location, "cursor-1")

      const url = new URL(String(fetchMock.mock.calls[0][0]), "http://localhost")
      expect(Object.fromEntries(url.searchParams)).toEqual({
        folder: FOLDER_ID,
        q: "logo",
        type: "image",
        sort: "date",
        order: "desc",
        limit: "50",
        cursor: "cursor-1",
      })
    })
  })

  describe("fetchMediaFiles unused", () => {
    it("sends unused=true only for an unused location", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { items: [], nextCursor: null, unused: { files: 0, bytes: 0 } }))
      fetchMock.mockResolvedValueOnce(json(200, { items: [], nextCursor: null, unused: null }))

      await fetchMediaFiles({ ...DEFAULT_MEDIA_LIBRARY_LOCATION, unused: true }, null)
      await fetchMediaFiles(DEFAULT_MEDIA_LIBRARY_LOCATION, null)

      const unusedQuery = new URL(String(fetchMock.mock.calls[0][0]), "http://localhost").searchParams
      const plainQuery = new URL(String(fetchMock.mock.calls[1][0]), "http://localhost").searchParams
      expect(unusedQuery.get("unused")).toBe("true")
      expect(plainQuery.has("unused")).toBe(false)
    })
  })

  describe("fetchMediaFileUsage", () => {
    it("requests the usage of a key containing / as one percent-encoded segment", async () => {
      const report = { key: "folder/photo.png", total: 0, sources: [], hiddenCount: 0 }
      fetchMock.mockResolvedValueOnce(json(200, report))

      const result = await fetchMediaFileUsage("folder/photo.png")

      expect(result).toEqual(report)
      expect(String(fetchMock.mock.calls[0][0])).toBe("/api/media-library/files/folder%2Fphoto.png/usage")
    })
  })

  describe("deleteMediaFiles", () => {
    it("POSTs { keys, confirmUsage } to /files/delete and returns the 200 body", async () => {
      const body = { deleted: [FILE_KEY], failed: [], totalBytes: 10, fileCount: 1 }
      fetchMock.mockResolvedValueOnce(json(200, body))

      const result = await deleteMediaFiles([FILE_KEY], null)

      expect(result).toEqual(body)
      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/media-library/files/delete")
      expect(init?.method).toBe("POST")
      expect(init?.body).toBe(JSON.stringify({ keys: [FILE_KEY], confirmUsage: null }))
    })

    it("rejects a 409 with an ApiError whose data carries the server's usageToken", async () => {
      const usageToken = "a".repeat(64)
      fetchMock.mockResolvedValueOnce(json(409, { error: "media_file_in_use", files: [], usageToken }))

      const rejection = deleteMediaFiles([FILE_KEY], null)

      await expect(rejection).rejects.toBeInstanceOf(ApiError)
      await expect(rejection).rejects.toMatchObject({ status: 409, data: { usageToken } })
    })
  })

  describe("fetchMediaFolders", () => {
    it("requests GET /api/media-library/folders and returns the folders array", async () => {
      const folders = [{ id: FOLDER_ID, name: "Press", parentId: null, fileCount: 2, createdAt: 1, updatedAt: 1 }]
      fetchMock.mockResolvedValueOnce(json(200, { folders }))

      const result = await fetchMediaFolders()

      expect(result).toEqual(folders)
      expect(String(fetchMock.mock.calls[0][0])).toBe("/api/media-library/folders")
    })
  })

  describe("renameMediaFile", () => {
    it("sends PATCH with the key percent-encoded as one segment and { displayName }", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { key: "1700000000-ab12cd34-my photo #1.png" }))

      await renameMediaFile("1700000000-ab12cd34-my photo #1.png", "Holiday")

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/media-library/files/1700000000-ab12cd34-my%20photo%20%231.png")
      expect(init?.method).toBe("PATCH")
      expect(init?.body).toBe(JSON.stringify({ displayName: "Holiday" }))
    })
  })

  describe("writes", () => {
    it("moveMediaFiles POSTs { keys, folderId } to /files/move", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { moved: 1 }))

      const result = await moveMediaFiles([FILE_KEY], null)

      expect(result).toEqual({ moved: 1 })
      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/media-library/files/move")
      expect(init?.method).toBe("POST")
      expect(init?.body).toBe(JSON.stringify({ keys: [FILE_KEY], folderId: null }))
    })

    it("posts the keys to files/lookup", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { files: [], missingKeys: [FILE_KEY] }))

      const result = await lookupMediaFiles([FILE_KEY])

      expect(result).toEqual({ files: [], missingKeys: [FILE_KEY] })
      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/media-library/files/lookup")
      expect(init?.method).toBe("POST")
      expect(init?.body).toBe(JSON.stringify({ keys: [FILE_KEY] }))
    })

    it("createMediaFolder POSTs { name, parentId } to /folders", async () => {
      fetchMock.mockResolvedValueOnce(json(201, { id: FOLDER_ID }))

      await createMediaFolder({ name: "Press", parentId: PARENT_ID })

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe("/api/media-library/folders")
      expect(init?.method).toBe("POST")
      expect(init?.body).toBe(JSON.stringify({ name: "Press", parentId: PARENT_ID }))
    })

    it("updateMediaFolder PATCHes the patch to /folders/:folderId", async () => {
      fetchMock.mockResolvedValueOnce(json(200, { id: FOLDER_ID }))

      await updateMediaFolder(FOLDER_ID, { parentId: null })

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe(`/api/media-library/folders/${FOLDER_ID}`)
      expect(init?.method).toBe("PATCH")
      expect(init?.body).toBe(JSON.stringify({ parentId: null }))
    })

    it("deleteMediaFolder sends DELETE to /folders/:folderId", async () => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))

      await deleteMediaFolder(FOLDER_ID)

      const [url, init] = fetchMock.mock.calls[0]
      expect(String(url)).toBe(`/api/media-library/folders/${FOLDER_ID}`)
      expect(init?.method).toBe("DELETE")
    })
  })

  describe("mediaErrorCode", () => {
    it("returns the media_* code of an ApiError body", () => {
      const error = new ApiError(409, { error: "media_folder_name_taken" })

      expect(mediaErrorCode(error)).toBe("media_folder_name_taken")
    })

    it("returns null for a problem document and for a non-API error", () => {
      const problem = new ApiError(400, { type: "https://beech.dev/problems/invalid", title: "Invalid" })

      expect(mediaErrorCode(problem)).toBeNull()
      expect(mediaErrorCode(new Error("boom"))).toBeNull()
    })
  })
})
