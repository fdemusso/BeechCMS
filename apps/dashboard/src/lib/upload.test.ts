// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Tests for lib/upload.ts. The real `hc` client runs against a stubbed `fetch`, so the assertions
 * are on the requests that actually leave the browser.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { MediaUploadError, deleteUpload, uploadFile, uploadMediaFile } from "./upload"

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })
}

const STORAGE_URL = "https://r2.example/put?sig=1"

describe("uploadFile", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("presigns, PUTs the bytes to storage, confirms the key and returns the media url", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    fetchMock
      .mockResolvedValueOnce(json(200, { uploadUrl: STORAGE_URL, key: "1700-abc-photo.png", expiresIn: 900 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(json(200, { url: "/api/media/1700-abc-photo.png" }))

    const url = await uploadFile(file)

    expect(url).toBe("/api/media/1700-abc-photo.png")
    const [presign, put, confirm] = fetchMock.mock.calls
    expect(String(presign[0])).toBe("/api/upload/presign")
    expect(presign[1]?.method).toBe("POST")
    expect(presign[1]?.body).toBe(JSON.stringify({ filename: "photo.png", mimeType: "image/png", sizeBytes: file.size }))
    expect(put[0]).toBe(STORAGE_URL)
    expect(put[1]).toMatchObject({ method: "PUT", headers: { "Content-Type": "image/png" }, body: file })
    expect(String(confirm[0])).toBe("/api/upload/confirm")
    expect(confirm[1]?.body).toBe(JSON.stringify({ key: "1700-abc-photo.png" }))
  })

  it("falls back to the multipart upload when the server cannot presign, sending no Content-Type of its own", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    fetchMock
      .mockResolvedValueOnce(json(501, { error: "presigned_urls_require_s3_credentials", message: "m" }))
      .mockResolvedValueOnce(json(200, { url: "/api/media/1700-abc-photo.png", key: "1700-abc-photo.png" }))

    const url = await uploadFile(file)

    expect(url).toBe("/api/media/1700-abc-photo.png")
    const [fallbackUrl, fallbackInit] = fetchMock.mock.calls[1]
    expect(String(fallbackUrl)).toBe("/api/upload")
    expect(fallbackInit?.method).toBe("POST")
    // Regression guard: a hand-set multipart Content-Type would lack the boundary the browser adds.
    expect(new Headers(fallbackInit?.headers).has("Content-Type")).toBe(false)
    const form = fallbackInit?.body as FormData
    expect((form.get("file") as File).name).toBe("photo.png")
  })

  it("does not fall back when the presign is refused for a reason other than missing storage credentials", async () => {
    const file = new File(["data"], "virus.exe", { type: "application/x-msdownload" })
    fetchMock.mockResolvedValueOnce(json(400, { error: "File type not allowed" }))

    const result = uploadFile(file)

    await expect(result).rejects.toMatchObject({ status: 400 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("rejects when the storage PUT answers a non-ok status, without confirming", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    fetchMock
      .mockResolvedValueOnce(json(200, { uploadUrl: STORAGE_URL, key: "1700-abc-photo.png", expiresIn: 900 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))

    const result = uploadFile(file)

    await expect(result).rejects.toThrow("Storage PUT failed: 500")
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe("deleteUpload", () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("deletes the key under /api/upload, percent-encoded so a name with a space or a hash stays one segment", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { success: true }))

    await deleteUpload("1700-abc-orphan #1.jpg")

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe("/api/upload/1700-abc-orphan%20%231.jpg")
    expect(init?.method).toBe("DELETE")
  })
})

interface FakeProgressEvent { lengthComputable: boolean; loaded: number; total: number }

/** Records what the code under test does to the request, and lets a test fire the browser's events. */
class FakeXhr {
  static instances: FakeXhr[] = []
  method = ""
  url = ""
  headers: Record<string, string> = {}
  body: unknown = null
  aborted = false
  status = 0
  upload: { onprogress: ((event: FakeProgressEvent) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null

  constructor() {
    FakeXhr.instances.push(this)
  }

  open(method: string, url: string) {
    this.method = method
    this.url = url
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }

  send(body: unknown) {
    this.body = body
  }

  abort() {
    this.aborted = true
  }

  finish(status: number) {
    this.status = status
    this.onload?.()
  }
}

async function startedPut(): Promise<FakeXhr> {
  await vi.waitFor(() => expect(FakeXhr.instances).toHaveLength(1))
  return FakeXhr.instances[0]
}

describe("uploadMediaFile", () => {
  const KEY = "1700-abc-photo.png"
  const FOLDER_ID = "7d1c2b3a-4e5f-4a6b-8c9d-0e1f2a3b4c5d"
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>

  beforeEach(() => {
    FakeXhr.instances = []
    fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("XMLHttpRequest", FakeXhr)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("presigns, PUTs through XHR with the file's Content-Type, confirms with the key and folder, and returns key and url", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    fetchMock
      .mockResolvedValueOnce(json(200, { uploadUrl: STORAGE_URL, key: KEY, expiresIn: 900 }))
      .mockResolvedValueOnce(json(200, { url: `/api/media/${KEY}` }))

    const upload = uploadMediaFile(file, { folderId: FOLDER_ID })
    const put = await startedPut()
    put.finish(200)
    const result = await upload

    expect(result).toEqual({ key: KEY, url: `/api/media/${KEY}` })
    expect(put).toMatchObject({ method: "PUT", url: STORAGE_URL, headers: { "Content-Type": "image/png" }, body: file })
    expect(fetchMock.mock.calls[1][1]?.body).toBe(JSON.stringify({ key: KEY, folderId: FOLDER_ID }))
  })

  it("reports progress as loaded over total fractions", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    const onProgress = vi.fn<(fraction: number) => void>()
    fetchMock
      .mockResolvedValueOnce(json(200, { uploadUrl: STORAGE_URL, key: KEY, expiresIn: 900 }))
      .mockResolvedValueOnce(json(200, { url: `/api/media/${KEY}` }))

    const upload = uploadMediaFile(file, { onProgress })
    const put = await startedPut()
    put.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 })
    put.upload.onprogress?.({ lengthComputable: false, loaded: 0, total: 0 })
    put.finish(200)
    await upload

    expect(onProgress.mock.calls).toEqual([[0.25]])
  })

  it("confirms with folderId null when no folder is given", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    fetchMock
      .mockResolvedValueOnce(json(200, { uploadUrl: STORAGE_URL, key: KEY, expiresIn: 900 }))
      .mockResolvedValueOnce(json(200, { url: `/api/media/${KEY}` }))

    const upload = uploadMediaFile(file)
    const put = await startedPut()
    put.finish(200)
    await upload

    expect(fetchMock.mock.calls[1][1]?.body).toBe(JSON.stringify({ key: KEY, folderId: null }))
  })

  it("rejects a presign 400 with a presign-stage MediaUploadError and sends no PUT", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    fetchMock.mockResolvedValueOnce(json(400, { error: "File too large" }))

    const upload = uploadMediaFile(file)

    await expect(upload).rejects.toMatchObject({ stage: "presign", status: 400 })
    await expect(upload).rejects.toBeInstanceOf(MediaUploadError)
    expect(FakeXhr.instances).toHaveLength(0)
  })

  it("rejects a PUT that answers 500 with a storage-stage error and never confirms", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    fetchMock.mockResolvedValueOnce(json(200, { uploadUrl: STORAGE_URL, key: KEY, expiresIn: 900 }))

    const upload = uploadMediaFile(file)
    const put = await startedPut()
    put.finish(500)

    await expect(upload).rejects.toMatchObject({ stage: "storage", status: 500 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("rejects a confirm 404 media_folder_not_found with the confirm stage and that code", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    fetchMock
      .mockResolvedValueOnce(json(200, { uploadUrl: STORAGE_URL, key: KEY, expiresIn: 900 }))
      .mockResolvedValueOnce(json(404, { error: "media_folder_not_found" }))

    const upload = uploadMediaFile(file, { folderId: FOLDER_ID })
    const put = await startedPut()
    put.finish(200)

    await expect(upload).rejects.toMatchObject({ stage: "confirm", status: 404, code: "media_folder_not_found" })
  })

  it("takes the multipart fallback on a presign 501 and returns its key and url without any progress call", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    const onProgress = vi.fn<(fraction: number) => void>()
    fetchMock
      .mockResolvedValueOnce(json(501, { error: "presigned_urls_require_s3_credentials" }))
      .mockResolvedValueOnce(json(200, { url: `/api/media/${KEY}`, key: KEY }))

    const result = await uploadMediaFile(file, { onProgress })

    expect(result).toEqual({ key: KEY, url: `/api/media/${KEY}` })
    expect(String(fetchMock.mock.calls[1][0])).toBe("/api/upload")
    expect(onProgress).not.toHaveBeenCalled()
    expect(FakeXhr.instances).toHaveLength(0)
  })

  it("aborts the XHR and rejects with the signal's AbortError when the signal fires during the PUT", async () => {
    const file = new File(["data"], "photo.png", { type: "image/png" })
    const controller = new AbortController()
    fetchMock.mockResolvedValueOnce(json(200, { uploadUrl: STORAGE_URL, key: KEY, expiresIn: 900 }))

    const upload = uploadMediaFile(file, { signal: controller.signal })
    const put = await startedPut()
    controller.abort()

    await expect(upload).rejects.toMatchObject({ name: "AbortError" })
    expect(put.aborted).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
