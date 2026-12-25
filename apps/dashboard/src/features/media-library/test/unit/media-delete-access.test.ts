// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"

import { canDeleteAnyFile, canDeleteFile, filesNotDeletable, type MediaDeleteAccess } from "../../lib/media-delete-access"

const VIEWER_ID = "11111111-1111-4111-8111-111111111111"
const OTHER_ID = "22222222-2222-4222-8222-222222222222"

const access = (overrides: Partial<MediaDeleteAccess>): MediaDeleteAccess => ({
  viewerId: VIEWER_ID,
  deleteOwn: false,
  deleteAny: false,
  ...overrides,
})

describe("canDeleteFile", () => {
  it("allows by uploader and permission: own file with deleteOwn, any file with deleteAny, a session-less file only with deleteAny", () => {
    const matrix = [
      { uploadedBy: VIEWER_ID, deleteOwn: true, deleteAny: false, allowed: true },
      { uploadedBy: OTHER_ID, deleteOwn: true, deleteAny: false, allowed: false },
      { uploadedBy: "", deleteOwn: true, deleteAny: false, allowed: false },
      { uploadedBy: VIEWER_ID, deleteOwn: false, deleteAny: true, allowed: true },
      { uploadedBy: OTHER_ID, deleteOwn: false, deleteAny: true, allowed: true },
      { uploadedBy: "", deleteOwn: false, deleteAny: true, allowed: true },
      { uploadedBy: VIEWER_ID, deleteOwn: false, deleteAny: false, allowed: false },
      { uploadedBy: OTHER_ID, deleteOwn: false, deleteAny: false, allowed: false },
      { uploadedBy: "", deleteOwn: false, deleteAny: false, allowed: false },
    ]

    const outcomes = matrix.map(({ uploadedBy, deleteOwn, deleteAny }) => canDeleteFile({ uploadedBy }, access({ deleteOwn, deleteAny })))

    expect(outcomes).toEqual(matrix.map((row) => row.allowed))
  })

  it("allows only deleteAny while the viewer id is still loading", () => {
    const own = canDeleteFile({ uploadedBy: VIEWER_ID }, access({ viewerId: null, deleteOwn: true }))
    const any = canDeleteFile({ uploadedBy: VIEWER_ID }, access({ viewerId: null, deleteAny: true }))

    expect([own, any]).toEqual([false, true])
  })
})

describe("filesNotDeletable", () => {
  const files = [{ uploadedBy: VIEWER_ID }, { uploadedBy: OTHER_ID }, { uploadedBy: "" }]

  it("returns only the files the viewer did not upload for a deleteOwn viewer", () => {
    const refused = filesNotDeletable(files, access({ deleteOwn: true }))

    expect(refused).toEqual([{ uploadedBy: OTHER_ID }, { uploadedBy: "" }])
  })

  it("returns none for a deleteAny viewer", () => {
    const refused = filesNotDeletable(files, access({ deleteAny: true }))

    expect(refused).toEqual([])
  })
})

describe("canDeleteAnyFile", () => {
  it("is true with either delete permission and false with neither", () => {
    const outcomes = [{ deleteOwn: true }, { deleteAny: true }, {}].map((grant) => canDeleteAnyFile(access(grant)))

    expect(outcomes).toEqual([true, true, false])
  })
})
