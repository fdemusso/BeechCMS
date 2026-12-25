// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useCallback, useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { uploadMediaFile } from "@/lib/upload"
import { MEDIA_LIBRARY_QUERY_KEYS } from "../consts/media-library.keys"
import type { MediaLibraryConstraint, MediaPickedFile } from "../lib/media-picker"
import { classifyUploadFailure, precheckUpload, type MediaUploadFailure } from "../lib/upload-failure"

export type MediaUploadStatus = "queued" | "uploading" | "done" | "failed"

export interface MediaUploadItem {
  readonly id: string
  readonly fileName: string
  readonly status: MediaUploadStatus
  /** 0..1 while the bytes go to storage; null when unknown (the dev multipart fallback). */
  readonly progress: number | null
  readonly failure: MediaUploadFailure | null
}

export interface MediaUploadQueue {
  readonly items: readonly MediaUploadItem[]
  readonly add: (files: readonly File[], folderId: string | null) => void
  readonly dismiss: (id: string) => void
  readonly clearFinished: () => void
}

export interface MediaUploadQueueOptions {
  /** The picker's field: files outside it fail before any request. */
  readonly constraint?: MediaLibraryConstraint
  /** Called once per confirmed upload, after the file is stored and tracked. */
  readonly onUploaded?: (file: MediaPickedFile) => void
}

export const MEDIA_UPLOAD_CONCURRENCY = 3

interface PendingJob {
  readonly file: File
  readonly folderId: string | null
}

/**
 * Uploads library files with bounded concurrency. The library cache is refreshed once per drained batch,
 * not once per file. Unmounting aborts every upload in flight.
 */
export function useMediaUploadQueue(options?: MediaUploadQueueOptions): MediaUploadQueue {
  const queryClient = useQueryClient()
  const [items, setItems] = useState<readonly MediaUploadItem[]>([])
  const jobs = useRef(new Map<string, PendingJob>())
  const started = useRef(new Set<string>())
  const controllers = useRef(new Map<string, AbortController>())
  const succeededSinceDrain = useRef(false)
  const mounted = useRef(true)
  const onUploadedRef = useRef(options?.onUploaded)
  const constraint = options?.constraint

  useEffect(() => {
    onUploadedRef.current = options?.onUploaded
  })

  useEffect(() => {
    mounted.current = true
    const inFlight = controllers.current
    return () => {
      mounted.current = false
      for (const controller of inFlight.values()) controller.abort()
    }
  }, [])

  const patchItem = useCallback((id: string, patch: Partial<MediaUploadItem>) => {
    if (!mounted.current) return
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }, [])

  const startUpload = useCallback(
    async (id: string) => {
      const job = jobs.current.get(id)
      if (!job) return
      const controller = new AbortController()
      controllers.current.set(id, controller)
      try {
        const uploaded = await uploadMediaFile(job.file, {
          folderId: job.folderId,
          signal: controller.signal,
          onProgress: (fraction) => patchItem(id, { progress: fraction }),
        })
        succeededSinceDrain.current = true
        patchItem(id, { status: "done", progress: 1 })
        if (mounted.current) onUploadedRef.current?.({ key: uploaded.key, url: uploaded.url, name: job.file.name })
      } catch (error) {
        patchItem(id, { status: "failed", failure: classifyUploadFailure(error) })
      } finally {
        controllers.current.delete(id)
        jobs.current.delete(id)
      }
    },
    [patchItem],
  )

  useEffect(() => {
    const uploading = items.filter((item) => item.status === "uploading").length
    const startable = items
      .filter((item) => item.status === "queued" && !started.current.has(item.id))
      .slice(0, MEDIA_UPLOAD_CONCURRENCY - uploading)
    if (startable.length > 0) {
      for (const item of startable) started.current.add(item.id)
      setItems((current) =>
        current.map((item) =>
          startable.some((candidate) => candidate.id === item.id) ? { ...item, status: "uploading", progress: 0 } : item,
        ),
      )
      for (const item of startable) void startUpload(item.id)
      return
    }

    const drained = items.every((item) => item.status === "done" || item.status === "failed")
    if (drained && succeededSinceDrain.current) {
      succeededSinceDrain.current = false
      void queryClient.invalidateQueries({ queryKey: MEDIA_LIBRARY_QUERY_KEYS.all })
    }
  }, [items, queryClient, startUpload])

  const add = useCallback((files: readonly File[], folderId: string | null) => {
    const added = files.map((file): MediaUploadItem => {
      const id = crypto.randomUUID()
      const refusal = precheckUpload(file, constraint)
      if (refusal === null) jobs.current.set(id, { file, folderId })
      return {
        id,
        fileName: file.name,
        status: refusal === null ? "queued" : "failed",
        progress: null,
        failure: refusal,
      }
    })
    setItems((current) => [...current, ...added])
  }, [constraint])

  const dismiss = useCallback((id: string) => {
    setItems((current) =>
      current.filter((item) => item.id !== id || (item.status !== "done" && item.status !== "failed")),
    )
  }, [])

  const clearFinished = useCallback(() => {
    setItems((current) => current.filter((item) => item.status === "queued" || item.status === "uploading"))
  }, [])

  return { items, add, dismiss, clearFinished }
}
