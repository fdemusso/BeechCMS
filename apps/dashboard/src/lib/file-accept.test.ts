// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { ARCHIVE_MIME_TYPES, DOCUMENT_MIME_TYPES, IMAGE_MIME_TYPES } from "@beechcms/core"
import { fileInputAccept, isImageFileUrl } from "./file-accept"

describe("fileInputAccept", () => {
  it("lists image MIME types for image, document MIME types for document, and all three lists for any", () => {
    const image = fileInputAccept("image").split(",")
    const document = fileInputAccept("document").split(",")
    const any = fileInputAccept("any").split(",")

    expect(image).toEqual([...IMAGE_MIME_TYPES])
    expect(document).toEqual([...DOCUMENT_MIME_TYPES])
    expect(any).toEqual([...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES, ...ARCHIVE_MIME_TYPES])
  })
})

describe("isImageFileUrl", () => {
  it("treats a relative /api/media URL ending in .png as an image and a .pdf or extensionless one as not", () => {
    const urls = ["/api/media/1700000000-abcd1234-logo.png", "/api/media/1700000000-abcd1234-brief.pdf", "/api/media/no-extension"]

    const results = urls.map(isImageFileUrl)

    expect(results).toEqual([true, false, false])
  })
})
