// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Decodes a base64 `data:` URL. Throws when it is not one. */
export function dataUrlToBlob(src: string): Blob {
  const comma = src.indexOf(",")
  const header = src.slice(0, comma)
  const mimeType = header.slice("data:".length).split(";")[0]
  if (comma === -1 || !mimeType || !header.endsWith(";base64")) {
    throw new Error("Invalid data URL")
  }
  const bytes = Uint8Array.from(atob(src.slice(comma + 1)), (char) => char.charCodeAt(0))
  return new Blob([bytes], { type: mimeType })
}
