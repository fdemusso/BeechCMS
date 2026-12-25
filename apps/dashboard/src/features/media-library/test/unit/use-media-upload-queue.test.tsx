// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import * as React from "react"

vi.mock("@/lib/upload", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/upload")>()),
  uploadMediaFile: vi.fn(),
}))

import { MediaUploadError, uploadMediaFile, type UploadMediaOptions, type UploadedMedia } from "@/lib/upload"
import { MEDIA_LIBRARY_QUERY_KEYS } from "../../consts/media-library.keys"
import { useMediaUploadQueue } from "../../hooks/use-media-upload-queue"

const FOLDER_ID = "7d1c2b3a-4e5f-4a6b-8c9d-0e1f2a3b4c5d"

interface Deferred {
  readonly options: UploadMediaOptions
  readonly resolve: () => void
  readonly reject: (error: unknown) => void
}

function png(name: string, size = 4): File {
  return new File([new Uint8Array(size)], name, { type: "image/png" })
}

describe("useMediaUploadQueue", () => {
  let queryClient: QueryClient
  let uploads: Deferred[]

  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  )

  const statuses = (items: readonly { status: string }[]) => items.map((item) => item.status)

  beforeEach(() => {
    vi.clearAllMocks()
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    uploads = []
    vi.mocked(uploadMediaFile).mockImplementation(
      (_file, options = {}) =>
        new Promise<UploadedMedia>((resolve, reject) => {
          uploads.push({
            options,
            resolve: () => resolve({ key: "1700000000-ab12cd34-a.png", url: "/api/media/a.png" }),
            reject,
          })
        }),
    )
  })

  it("starts exactly three of five files and starts the next queued one when one settles", async () => {
    const { result } = renderHook(() => useMediaUploadQueue(), { wrapper })

    act(() => result.current.add([1, 2, 3, 4, 5].map((n) => png(`f${n}.png`)), null))
    await waitFor(() => expect(statuses(result.current.items)).toEqual(["uploading", "uploading", "uploading", "queued", "queued"]))
    act(() => uploads[0].resolve())

    await waitFor(() => expect(statuses(result.current.items)).toEqual(["done", "uploading", "uploading", "uploading", "queued"]))
  })

  it("marks a 0-byte file failed as empty without ever calling uploadMediaFile", async () => {
    const { result } = renderHook(() => useMediaUploadQueue(), { wrapper })

    act(() => result.current.add([png("empty.png", 0)], null))

    await waitFor(() => expect(result.current.items[0]).toMatchObject({ status: "failed", failure: "empty" }))
    expect(uploadMediaFile).not.toHaveBeenCalled()
  })

  it("marks a rejected upload failed with the classified reason and still starts the next queued file", async () => {
    const { result } = renderHook(() => useMediaUploadQueue(), { wrapper })

    act(() => result.current.add([1, 2, 3, 4].map((n) => png(`f${n}.png`)), null))
    await waitFor(() => expect(uploads).toHaveLength(3))
    act(() => uploads[0].reject(new MediaUploadError("storage", 500, null)))

    await waitFor(() => expect(statuses(result.current.items)).toEqual(["failed", "uploading", "uploading", "uploading"]))
    expect(result.current.items[0].failure).toBe("storage")
  })

  it("passes the folder id given to add to every upload of that call", async () => {
    const { result } = renderHook(() => useMediaUploadQueue(), { wrapper })

    act(() => result.current.add([png("a.png"), png("b.png")], FOLDER_ID))

    await waitFor(() => expect(uploads).toHaveLength(2))
    expect(vi.mocked(uploadMediaFile).mock.calls.map(([, options]) => options?.folderId)).toEqual([FOLDER_ID, FOLDER_ID])
  })

  it("updates an item's progress from the progress callback", async () => {
    const { result } = renderHook(() => useMediaUploadQueue(), { wrapper })

    act(() => result.current.add([png("a.png")], null))
    await waitFor(() => expect(uploads).toHaveLength(1))
    act(() => uploads[0].options.onProgress?.(0.5))

    await waitFor(() => expect(result.current.items[0].progress).toBe(0.5))
  })

  it("invalidates the library query key exactly once when a batch drains with at least one success", async () => {
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")
    const { result } = renderHook(() => useMediaUploadQueue(), { wrapper })

    act(() => result.current.add([png("a.png"), png("b.png")], null))
    await waitFor(() => expect(uploads).toHaveLength(2))
    act(() => uploads[0].resolve())
    act(() => uploads[1].resolve())

    await waitFor(() => expect(statuses(result.current.items)).toEqual(["done", "done"]))
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: MEDIA_LIBRARY_QUERY_KEYS.all })
  })

  it("calls onUploaded once per confirmed upload with key, url and name", async () => {
    const onUploaded = vi.fn()
    const { result } = renderHook(() => useMediaUploadQueue({ onUploaded }), { wrapper })
    act(() => result.current.add([png("logo.png")], null))
    await waitFor(() => expect(uploads).toHaveLength(1))

    act(() => uploads[0].resolve())

    await waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1))
    expect(onUploaded).toHaveBeenCalledWith({ key: "1700000000-ab12cd34-a.png", url: "/api/media/a.png", name: "logo.png" })
  })

  it("never calls onUploaded for a failed upload", async () => {
    const onUploaded = vi.fn()
    const { result } = renderHook(() => useMediaUploadQueue({ onUploaded }), { wrapper })
    act(() => result.current.add([png("logo.png")], null))
    await waitFor(() => expect(uploads).toHaveLength(1))

    act(() => uploads[0].reject(new MediaUploadError("storage", 500, null)))

    await waitFor(() => expect(result.current.items[0].status).toBe("failed"))
    expect(onUploaded).not.toHaveBeenCalled()
  })

  it("fails a file outside the constraint before any request", async () => {
    const constraint = { accept: "document", maxBytes: 1000 } as const
    const { result } = renderHook(() => useMediaUploadQueue({ constraint }), { wrapper })

    act(() => result.current.add([png("logo.png")], null))

    await waitFor(() => expect(result.current.items[0]).toMatchObject({ status: "failed", failure: "not_accepted" }))
    expect(uploadMediaFile).not.toHaveBeenCalled()
  })

  it("aborts the in-flight uploads' signals on unmount", async () => {
    const { result, unmount } = renderHook(() => useMediaUploadQueue(), { wrapper })

    act(() => result.current.add([png("a.png")], null))
    await waitFor(() => expect(uploads).toHaveLength(1))
    const signal = uploads[0].options.signal
    unmount()

    expect(signal?.aborted).toBe(true)
  })
})
