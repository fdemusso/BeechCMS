// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  ARCHIVE_MIME_TYPES,
  DOCUMENT_MIME_TYPES,
  IMAGE_EXTENSIONS,
  IMAGE_MIME_TYPES,
  extensionFromUrl,
  type FileAccept,
} from "@beechcms/core"

const ACCEPTED_MIME_TYPES: Record<FileAccept, readonly string[]> = {
  image: IMAGE_MIME_TYPES,
  document: DOCUMENT_MIME_TYPES,
  any: [...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES, ...ARCHIVE_MIME_TYPES],
}

/** The `accept` attribute of a file input for a field's accepted kind: the MIME types an upload may carry. */
export function fileInputAccept(accept: FileAccept): string {
  return ACCEPTED_MIME_TYPES[accept].join(",")
}

/** True when the URL's extension is an image extension. Relative URLs resolve against the page; no extension = false. */
export function isImageFileUrl(url: string): boolean {
  try {
    const absolute = new URL(url, window.location.origin).href
    const extension = extensionFromUrl(absolute)
    return extension !== null && IMAGE_EXTENSIONS.has(extension)
  } catch {
    return false
  }
}
