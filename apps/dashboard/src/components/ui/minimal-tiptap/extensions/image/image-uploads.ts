// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

type ImageProblemReason = "type" | "size" | "empty" | "unreadable"

/** An image that could not enter the document. `name` is null when the source gave none. */
export interface ImageProblem {
  name: string | null
  reason: ImageProblemReason
}

/** `waiting` until the image is in the document and a slot is free. */
export type ImageUploadStatus = "waiting" | "uploading" | "failed" | "done"

interface ImageUploadsOptions {
  allowedMimeTypes: readonly string[]
  maxFileSize: number
  upload: (file: File) => Promise<string>
  /** An upload ended, well or not, or started again. */
  onSettled: () => void
  onFailure: (file: File, error: unknown) => void
  onProblems: (problems: ImageProblem[]) => void
}

interface Entry {
  file: File
  status: ImageUploadStatus
  storedSrc: string | null
}

const MAX_CONCURRENT_UPLOADS = 3

/**
 * The files added to one editor, by the temporary `blob:` address their nodes carry. It outlives the nodes: an image
 * deleted during its upload can come back with an undo, after the address in the history has been replaced.
 */
export class ImageUploads {
  readonly #options: ImageUploadsOptions
  readonly #entries = new Map<string, Entry>()
  readonly #listeners = new Set<() => void>()
  #problems: ImageProblem[] = []
  #queue: string[] = []
  #running = 0
  #disposed = false

  constructor(options: ImageUploadsOptions) {
    this.#options = options
  }

  accepts(file: File): boolean {
    return this.#problemOf(file) === null
  }

  /** Returns the temporary address of the file, or null when it is refused. The upload starts with {@link start}. */
  add(file: File): string | null {
    const reason = this.#problemOf(file)
    if (reason) {
      this.refuse({ name: file.name, reason })
      return null
    }
    const src = URL.createObjectURL(file)
    this.#entries.set(src, { file, status: "waiting", storedSrc: null })
    return src
  }

  refuse(problem: ImageProblem): void {
    this.#problems.push(problem)
  }

  /** Tells the author about the images refused since the last report. False when there are none. */
  reportProblems(): boolean {
    const problems = this.#problems
    this.#problems = []
    if (problems.length > 0) this.#options.onProblems(problems)
    return problems.length > 0
  }

  /** Drops them unsaid: the content they come from is not used. */
  forgetProblems(): void {
    this.#problems = []
  }

  statusOf(src: string): ImageUploadStatus | null {
    return this.#entries.get(src)?.status ?? null
  }

  isPending(src: string): boolean {
    const status = this.statusOf(src)
    return status === "waiting" || status === "uploading"
  }

  /** The stored address that replaces a temporary one, once there is one. */
  storedSrcOf(src: string): string | null {
    return this.#entries.get(src)?.storedSrc ?? null
  }

  start(src: string): void {
    if (this.statusOf(src) !== "waiting" || this.#queue.includes(src)) return
    this.#queue.push(src)
    this.#runNext()
  }

  retry(src: string): void {
    if (this.statusOf(src) !== "failed") return
    this.#setStatus(src, "waiting")
    this.start(src)
    this.#options.onSettled()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  dispose(): void {
    this.#disposed = true
    this.#queue = []
    for (const src of this.#entries.keys()) URL.revokeObjectURL(src)
  }

  #problemOf(file: File): ImageProblemReason | null {
    if (!this.#options.allowedMimeTypes.includes(file.type)) return "type"
    if (file.size === 0) return "empty"
    if (file.size > this.#options.maxFileSize) return "size"
    return null
  }

  #setStatus(src: string, status: ImageUploadStatus): void {
    const entry = this.#entries.get(src)
    if (!entry) return
    entry.status = status
    for (const listener of this.#listeners) listener()
  }

  #runNext(): void {
    while (this.#running < MAX_CONCURRENT_UPLOADS) {
      const src = this.#queue.shift()
      if (src === undefined) return
      void this.#run(src)
    }
  }

  async #run(src: string): Promise<void> {
    const entry = this.#entries.get(src)
    if (!entry) return
    this.#running++
    this.#setStatus(src, "uploading")
    try {
      entry.storedSrc = await this.#options.upload(entry.file)
      this.#setStatus(src, "done")
    } catch (error) {
      this.#setStatus(src, "failed")
      if (!this.#disposed) this.#options.onFailure(entry.file, error)
    }
    this.#running--
    if (this.#disposed) return
    this.#runNext()
    this.#options.onSettled()
  }
}
