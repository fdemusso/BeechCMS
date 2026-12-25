// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { isApiError } from './http/api-error'
import { rpc } from './rpc'

export async function uploadFile(file: File): Promise<string> {
  try {
    // 1. Try modern Presigned URL upload (Zero Worker CPU/RAM)
    const presignResponse = await rpc.api.upload.presign.$post({
      json: { filename: file.name, mimeType: file.type, sizeBytes: file.size },
    })
    const presign = await presignResponse.json()

    const putRes = await fetch(presign.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
    })
    if (!putRes.ok) throw new Error(`Storage PUT failed: ${putRes.status}`)

    const confirmResponse = await rpc.api.upload.confirm.$post({ json: { key: presign.key } })
    return (await confirmResponse.json()).url
  } catch (err) {
    // If presign is unsupported or unconfigured (501 / presigned_urls_require_s3_credentials), fallback to proxied /upload
    if (
      isApiError(err) &&
      (err.status === 501 || err.data?.error === 'presigned_urls_require_s3_credentials')
    ) {
      const res = await rpc.api.upload.$post({ form: { file } })
      return (await res.json()).url
    }

    if (isApiError(err) && err.data?.message) {
      throw new Error(err.data.message)
    }
    throw err
  }
}

/**
 * Deletes an upload by its storage key. `hc` puts a path parameter in the URL as given, so the
 * key is encoded here: a name with a space or a `#` would otherwise cut the path short.
 */
export async function deleteUpload(key: string): Promise<void> {
  await rpc.api.upload[':key'].$delete({ param: { key: encodeURIComponent(key) } })
}

export interface UploadedMedia { key: string; url: string }

export type MediaUploadStage = 'presign' | 'storage' | 'confirm'

/** A library upload that failed at a known step. `code` is the body's `error` field when the API sent one. */
export class MediaUploadError extends Error {
  // Declared, not constructor parameter properties: `erasableSyntaxOnly` forbids those.
  readonly stage: MediaUploadStage
  readonly status: number | null
  readonly code: string | null

  constructor(stage: MediaUploadStage, status: number | null, code: string | null, options?: { cause?: unknown }) {
    super(`Media upload failed at ${stage}${status === null ? '' : ` (${status})`}`, options)
    this.name = 'MediaUploadError'
    this.stage = stage
    this.status = status
    this.code = code
  }
}

export interface UploadMediaOptions {
  /** Folder the confirmed file lands in; null or absent = the root. The dev-only multipart fallback is root-only. */
  folderId?: string | null
  /** Fraction 0..1 of the bytes sent to storage. Never called on the multipart fallback. */
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

function isMultipartFallbackSignal(error: unknown): boolean {
  return isApiError(error) && (error.status === 501 || error.data?.error === 'presigned_urls_require_s3_credentials')
}

function toUploadError(stage: MediaUploadStage, error: unknown): unknown {
  if (!isApiError(error)) return error
  return new MediaUploadError(stage, error.status, error.data?.error ?? null, { cause: error })
}

/** PUTs the file with XHR, the only browser API that reports upload progress. */
function putToStorage(
  uploadUrl: string,
  file: File,
  onProgress: ((fraction: number) => void) | undefined,
  signal: AbortSignal | undefined,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }

    const xhr = new XMLHttpRequest()
    const onAbort = () => {
      xhr.abort()
      reject(signal?.reason)
    }
    const settle = (finish: () => void) => {
      signal?.removeEventListener('abort', onAbort)
      finish()
    }

    xhr.open('PUT', uploadUrl)
    xhr.setRequestHeader('Content-Type', file.type)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total)
    }
    xhr.onload = () =>
      settle(() =>
        xhr.status >= 200 && xhr.status < 300
          ? resolve()
          : reject(new MediaUploadError('storage', xhr.status, null)),
      )
    xhr.onerror = () => settle(() => reject(new MediaUploadError('storage', null, null)))
    signal?.addEventListener('abort', onAbort, { once: true })
    xhr.send(file)
  })
}

/** Presign → PUT to storage with progress → confirm into the folder. Returns the key and the URL fields store. */
export async function uploadMediaFile(file: File, options: UploadMediaOptions = {}): Promise<UploadedMedia> {
  let presign: { uploadUrl: string; key: string }
  try {
    const presignResponse = await rpc.api.upload.presign.$post({
      json: { filename: file.name, mimeType: file.type, sizeBytes: file.size },
    })
    presign = await presignResponse.json()
  } catch (error) {
    if (!isMultipartFallbackSignal(error)) throw toUploadError('presign', error)
    try {
      const response = await rpc.api.upload.$post({ form: { file } })
      const { url, key } = await response.json()
      return { key, url }
    } catch (fallbackError) {
      throw toUploadError('presign', fallbackError)
    }
  }

  await putToStorage(presign.uploadUrl, file, options.onProgress, options.signal)

  try {
    const confirmResponse = await rpc.api.upload.confirm.$post({
      json: { key: presign.key, folderId: options.folderId ?? null },
    })
    return { key: presign.key, url: (await confirmResponse.json()).url }
  } catch (error) {
    throw toUploadError('confirm', error)
  }
}
