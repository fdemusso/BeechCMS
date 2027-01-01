// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ImageOptions } from "@tiptap/extension-image"
import { Image as TiptapImage } from "@tiptap/extension-image"
import { ReactNodeViewRenderer } from "@tiptap/react"
import { ImageViewBlock } from "./components/image-view-block"
import { randomId, sanitizeUrl } from "../../shared"
import { Fragment } from "@tiptap/pm/model"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { dataUrlToBlob } from "./data-url"
import { adoptImages, moveCursorAfterImage, settleImages, startUploads } from "./image-nodes"
import { ImageUploads, type ImageProblem } from "./image-uploads"

type ImageAction = "download" | "copyImage" | "copyLink"

interface DownloadImageCommandProps {
  src: string
  alt?: string
}

interface ImageActionProps extends DownloadImageCommandProps {
  action: ImageAction
}

interface CustomImageOptions extends ImageOptions {
  allowedMimeTypes: readonly string[]
  maxFileSize: number
  uploadFn: (file: File) => Promise<string>
  onProblems?: (problems: ImageProblem[]) => void
  onUploadError?: (file: File, error: unknown) => void
  onActionSuccess?: (props: ImageActionProps) => void
  onActionError?: (error: Error, props: ImageActionProps) => void
  downloadImage?: (
    props: ImageActionProps,
    options: CustomImageOptions
  ) => Promise<void>
  copyImage?: (
    props: ImageActionProps,
    options: CustomImageOptions
  ) => Promise<void>
  copyLink?: (
    props: ImageActionProps,
    options: CustomImageOptions
  ) => Promise<void>
}

interface ImageStorage {
  uploads: ImageUploads
}

declare module "@tiptap/react" {
  interface Storage {
    image: ImageStorage
  }
  interface Commands<ReturnType> {
    setImages: {
      setImages: (
        attrs: { src: string | File; alt?: string | null; decorative?: boolean; title?: string }[]
      ) => ReturnType
    }
    downloadImage: {
      downloadImage: (attrs: DownloadImageCommandProps) => ReturnType
    }
    copyImage: {
      copyImage: (attrs: DownloadImageCommandProps) => ReturnType
    }
    copyLink: {
      copyLink: (attrs: DownloadImageCommandProps) => ReturnType
    }
    insertImageFiles: {
      /** Uploads the files and inserts their images at `pos`, or at the selection. Reports the files it refuses. */
      insertImageFiles: (files: readonly File[], pos?: number) => ReturnType
    }
  }
}

const handleError = (
  error: unknown,
  props: ImageActionProps,
  errorHandler?: (error: Error, props: ImageActionProps) => void
): void => {
  const typedError = error instanceof Error ? error : new Error("Unknown error")
  errorHandler?.(typedError, props)
}

const handleImageUrl = async (
  src: string
): Promise<{ blob: Blob; extension: string }> => {
  const response = await fetch(src)
  if (!response.ok) throw new Error("Failed to fetch image")
  const blob = await response.blob()
  const extension = blob.type.split(/\/|\+/)[1]
  return { blob, extension }
}

const fetchImageBlob = async (
  src: string
): Promise<{ blob: Blob; extension: string }> => {
  if (!src.startsWith("data:")) return handleImageUrl(src)
  const blob = dataUrlToBlob(src)
  return { blob, extension: blob.type.split(/\/|\+/)[1] }
}

const saveImage = async (
  blob: Blob,
  name: string,
  extension: string
): Promise<void> => {
  const imageURL = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = imageURL
  link.download = `${name}.${extension}`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(imageURL)
}

const downloadImage = async (
  props: ImageActionProps,
  options: CustomImageOptions
): Promise<void> => {
  const { src, alt } = props
  const potentialName = alt || "image"

  try {
    const { blob, extension } = await fetchImageBlob(src)
    await saveImage(blob, potentialName, extension)
    options.onActionSuccess?.({ ...props, action: "download" })
  } catch (error) {
    handleError(error, { ...props, action: "download" }, options.onActionError)
  }
}

const copyImage = async (
  props: ImageActionProps,
  options: CustomImageOptions
): Promise<void> => {
  const { src } = props
  try {
    const res = await fetch(src)
    if (!res.ok) throw new Error("Failed to fetch image")
    const blob = await res.blob()
    await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })])
    options.onActionSuccess?.({ ...props, action: "copyImage" })
  } catch (error) {
    handleError(error, { ...props, action: "copyImage" }, options.onActionError)
  }
}

const copyLink = async (
  props: ImageActionProps,
  options: CustomImageOptions
): Promise<void> => {
  const { src } = props
  try {
    await navigator.clipboard.writeText(src)
    options.onActionSuccess?.({ ...props, action: "copyLink" })
  } catch (error) {
    handleError(error, { ...props, action: "copyLink" }, options.onActionError)
  }
}

export const Image = TiptapImage.extend<CustomImageOptions, ImageStorage>({
  atom: true,

  addOptions() {
    const parentOptions = this.parent?.() || {}
    return {
      ...parentOptions,
      inline: false,
      allowBase64: false,
      HTMLAttributes: {},
      resize: false,

      allowedMimeTypes: [],
      maxFileSize: 0,
      uploadFn: () => Promise.reject(new Error("No upload function")),
      downloadImage: undefined,
      copyImage: undefined,
      copyLink: undefined,
    }
  },

  addStorage() {
    return { uploads: undefined as unknown as ImageUploads }
  },

  // The uploads belong to one editor, and the storage is filled before there is one.
  onBeforeCreate() {
    const { editor, options } = this
    this.storage.uploads = new ImageUploads({
      allowedMimeTypes: options.allowedMimeTypes,
      maxFileSize: options.maxFileSize,
      upload: options.uploadFn,
      onSettled: () => {
        if (editor.isDestroyed) return
        const tr = settleImages(editor.state, this.storage.uploads) ?? editor.state.tr.setMeta("addToHistory", false)
        editor.view.dispatch(tr)
      },
      onFailure: (file, error) => options.onUploadError?.(file, error),
      onProblems: (problems) => options.onProblems?.(problems),
    })
  },

  onDestroy() {
    this.storage.uploads.dispose()
  },

  addProseMirrorPlugins() {
    const { uploads } = this.storage
    return [
      new Plugin({
        key: new PluginKey("imageUploads"),
        appendTransaction: (transactions, _oldState, newState) =>
          transactions.some(({ docChanged }) => docChanged) ? settleImages(newState, uploads) : null,
        view: () => ({
          update: (view, previous) => {
            if (!view.state.doc.eq(previous.doc)) startUploads(view.state.doc, uploads)
          },
        }),
      }),
    ]
  },

  addAttributes() {
    return {
      src: {
        default: null,
      },
      alt: {
        default: null,
      },
      // Its own attribute: documents saved before it hold `alt: ""` on images that nobody described.
      decorative: {
        default: false,
        parseHTML: (element) => element.getAttribute("data-decorative") === "true",
        renderHTML: ({ decorative }) => (decorative ? { "data-decorative": "true" } : {}),
      },
      title: {
        default: null,
      },
      id: {
        default: null,
      },
      width: {
        default: null,
      },
      height: {
        default: null,
      },
      fileName: {
        default: null,
      },
    }
  },

  addCommands() {
    return {
      setImages:
        (images) =>
        ({ commands, tr }) => {
          const { uploads } = this.storage
          const nodes = images.flatMap(({ src, alt, decorative, title }) => {
            const attrs = { id: randomId(), alt, decorative: decorative ?? false, title }
            if (src instanceof File) {
              const uploadSrc = uploads.add(src)
              return uploadSrc ? [this.type.create({ ...attrs, src: uploadSrc, fileName: src.name })] : []
            }
            // A link typed without its protocol gets one; embedded data keeps its own and is uploaded.
            const link = src.startsWith("data:") ? src : sanitizeUrl(src)
            return adoptImages(Fragment.from(this.type.create({ ...attrs, src: link })), uploads).content
          })
          uploads.reportProblems()
          if (nodes.length === 0 || !commands.insertContent(nodes.map((node) => node.toJSON()))) return false
          moveCursorAfterImage(tr)
          return true
        },

      insertImageFiles:
        (files, pos) =>
        ({ commands, tr }) => {
          const { uploads } = this.storage
          const nodes = files.flatMap((file) => {
            const src = uploads.add(file)
            return src ? [{ type: this.name, attrs: { id: randomId(), src, fileName: file.name } }] : []
          })
          uploads.reportProblems()
          if (nodes.length === 0) return false
          const inserted = pos === undefined ? commands.insertContent(nodes) : commands.insertContentAt(pos, nodes)
          if (inserted) moveCursorAfterImage(tr)
          return inserted
        },

      downloadImage: (attrs) => () => {
        const downloadFunc = this.options.downloadImage || downloadImage
        void downloadFunc({ ...attrs, action: "download" }, this.options)
        return true
      },

      copyImage: (attrs) => () => {
        const copyImageFunc = this.options.copyImage || copyImage
        void copyImageFunc({ ...attrs, action: "copyImage" }, this.options)
        return true
      },

      copyLink: (attrs) => () => {
        const copyLinkFunc = this.options.copyLink || copyLink
        void copyLinkFunc({ ...attrs, action: "copyLink" }, this.options)
        return true
      },
    }
  },

  addNodeView() {
    return ReactNodeViewRenderer(ImageViewBlock, {
      className: "block-node",
    })
  },
})
