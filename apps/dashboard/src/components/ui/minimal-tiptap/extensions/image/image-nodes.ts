// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Fragment, Slice, type Node } from "@tiptap/pm/model"
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state"
import { getFileTypeByMime } from "@beechcms/core"
import { dataUrlToBlob } from "./data-url"
import type { ImageUploads } from "./image-uploads"

const IMAGE_NODE = "image"
const URL_SCHEME = /^([a-z][a-z0-9+.-]*):/i

const isTemporarySrc = (src: unknown): boolean => typeof src === "string" && src.startsWith("blob:")

/** Replaces or, with null, removes the images of a fragment. A node left without the content it needs gets it empty. */
function mapImages(fragment: Fragment, replace: (image: Node) => Node | null): Fragment {
  const nodes: Node[] = []
  let changed = false
  fragment.forEach((node) => {
    const next = node.type.name === IMAGE_NODE ? replace(node) : mapImagesInside(node, replace)
    if (next !== node) changed = true
    if (next) nodes.push(next)
  })
  return changed ? Fragment.fromArray(nodes) : fragment
}

function mapImagesInside(node: Node, replace: (image: Node) => Node | null): Node {
  const content = mapImages(node.content, replace)
  if (content === node.content) return node
  const missing = node.type.contentMatch.fillBefore(content, true)
  return node.copy(missing ? content.append(missing) : content)
}

function findImages(doc: Node, visit: (src: string, pos: number) => void): void {
  doc.descendants((node, pos) => {
    if (node.type.name === IMAGE_NODE && typeof node.attrs.src === "string") visit(node.attrs.src, pos)
  })
}

/** The document to save: an image that is not stored yet has an address that only works in this tab. */
export function withoutTemporaryImages(doc: Node): Node {
  return mapImagesInside(doc, (image) => (isTemporarySrc(image.attrs.src) ? null : image))
}

function dataUrlToFile(src: string): File | null {
  try {
    const blob = dataUrlToBlob(src)
    const extension = getFileTypeByMime(blob.type)?.extension
    return new File([blob], extension ? `image.${extension}` : "image", { type: blob.type })
  } catch {
    return null
  }
}

/** Makes an image from outside storable: embedded data becomes an upload, and an address nobody else can open goes. */
function adoptImage(image: Node, uploads: ImageUploads): Node | null {
  const src = typeof image.attrs.src === "string" ? image.attrs.src.trim() : ""
  const scheme = URL_SCHEME.exec(src)?.[1].toLowerCase()
  if (src !== "" && (scheme === undefined || scheme === "http" || scheme === "https")) return image
  if (scheme === "blob" && uploads.statusOf(src)) return image

  const file = scheme === "data" ? dataUrlToFile(src) : null
  if (!file) {
    uploads.refuse({ name: null, reason: "unreadable" })
    return null
  }
  const uploadSrc = uploads.add(file)
  return uploadSrc ? image.type.create({ ...image.attrs, src: uploadSrc, fileName: file.name }) : null
}

export function adoptImages(content: Fragment, uploads: ImageUploads): Fragment {
  return mapImages(content, (image) => adoptImage(image, uploads))
}

export function adoptSlice(slice: Slice, uploads: ImageUploads): Slice {
  const content = adoptImages(slice.content, uploads)
  return content === slice.content ? slice : new Slice(content, slice.openStart, slice.openEnd)
}

/** True when the HTML of a paste or a drop says more than its files, which are then only a picture of the same content. */
export function prefersHtml(html: string, slice: Slice, files: readonly File[], uploads: ImageUploads): boolean {
  if (!html) return false
  if (slice.content.textBetween(0, slice.content.size, " ").trim()) return true
  let images = 0
  slice.content.descendants((node) => {
    if (node.type.name === IMAGE_NODE) images++
  })
  return images > files.length || (images > 0 && !files.some((file) => uploads.accepts(file)))
}

/**
 * Moves the cursor after an image just inserted. The insertion leaves the image selected, and the next paste or key
 * press would replace it.
 */
export function moveCursorAfterImage(tr: Transaction): void {
  const { selection } = tr
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== IMAGE_NODE) return
  const $end = tr.doc.resolve(selection.to)
  const next = $end.nodeAfter && Selection.near($end, 1)
  if (next instanceof TextSelection) {
    tr.setSelection(next)
    return
  }
  const paragraph = $end.parent.contentMatchAt($end.index()).defaultType?.createAndFill()
  if (paragraph) tr.insert($end.pos, paragraph).setSelection(TextSelection.create(tr.doc, $end.pos + 1))
}

/** Puts the stored address on the images whose upload is done. Null when there are none. */
export function settleImages(state: EditorState, uploads: ImageUploads): Transaction | null {
  const tr = state.tr
  findImages(state.doc, (src, pos) => {
    const storedSrc = uploads.storedSrcOf(src)
    if (storedSrc) tr.setNodeAttribute(pos, "src", storedSrc)
  })
  // Out of the history: an undo would bring back the temporary address.
  return tr.docChanged ? tr.setMeta("addToHistory", false) : null
}

export function startUploads(doc: Node, uploads: ImageUploads): void {
  findImages(doc, (src) => uploads.start(src))
}

export function hasPendingUploads(doc: Node, uploads: ImageUploads): boolean {
  let pending = false
  findImages(doc, (src) => {
    pending ||= uploads.isPending(src)
  })
  return pending
}
