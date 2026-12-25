// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { MediaFolder } from "@beechcms/core"

import { buildMediaFolderTree, mediaFolderDescendantIds, mediaFolderPath, type MediaFolderNode } from "../../lib/folder-tree"

const PRESS = "11111111-1111-4111-8111-111111111111"
const LOGOS = "22222222-2222-4222-8222-222222222222"
const ARCHIVE = "33333333-3333-4333-8333-333333333333"
const BRANDS = "44444444-4444-4444-8444-444444444444"
const ORPHAN = "55555555-5555-4555-8555-555555555555"
const MISSING_PARENT = "99999999-9999-4999-8999-999999999999"

function folder(id: string, name: string, parentId: string | null): MediaFolder {
  return { id, name, parentId, fileCount: 0, createdAt: 1700000000, updatedAt: 1700000000 }
}

function listedIds(nodes: readonly MediaFolderNode[]): string[] {
  return nodes.flatMap((node) => [node.folder.id, ...listedIds(node.children)])
}

describe("buildMediaFolderTree", () => {
  it("nests children under their parent and sorts siblings by name, ignoring case", () => {
    const folders = [folder(LOGOS, "logos", PRESS), folder(ARCHIVE, "Archive", PRESS), folder(PRESS, "Press", null)]

    const tree = buildMediaFolderTree(folders)

    expect(tree).toHaveLength(1)
    expect(tree[0].children.map((node) => node.folder.name)).toEqual(["Archive", "logos"])
  })

  it("makes a folder whose parent is missing a root", () => {
    const tree = buildMediaFolderTree([folder(ORPHAN, "Lost", MISSING_PARENT), folder(PRESS, "Press", null)])

    expect(tree.map((node) => node.folder.id)).toEqual([ORPHAN, PRESS])
  })

  it("terminates on a corrupt parent cycle and lists each folder once", () => {
    const tree = buildMediaFolderTree([folder(PRESS, "Press", LOGOS), folder(LOGOS, "Logos", PRESS)])

    expect(listedIds(tree).sort()).toEqual([PRESS, LOGOS].sort())
  })
})

describe("mediaFolderDescendantIds", () => {
  it("contains the folder and every descendant, and no sibling", () => {
    const folders = [
      folder(PRESS, "Press", null),
      folder(LOGOS, "Logos", PRESS),
      folder(BRANDS, "Brands", LOGOS),
      folder(ARCHIVE, "Archive", null),
    ]

    const ids = mediaFolderDescendantIds(folders, PRESS)

    expect([...ids].sort()).toEqual([PRESS, LOGOS, BRANDS].sort())
  })
})

describe("mediaFolderPath", () => {
  it("returns root to folder segments, and an empty path for the root", () => {
    const folders = [folder(PRESS, "Press", null), folder(LOGOS, "Logos", PRESS)]

    expect(mediaFolderPath(folders, LOGOS)).toEqual([
      { id: PRESS, name: "Press" },
      { id: LOGOS, name: "Logos" },
    ])
    expect(mediaFolderPath(folders, null)).toEqual([])
  })
})
