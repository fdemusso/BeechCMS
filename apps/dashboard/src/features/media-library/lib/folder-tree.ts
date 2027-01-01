// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { compareText } from "@/lib/locale"
import { resolveMediaFolderPaths, type MediaFolder, type MediaFolderPathSegment } from "@beechcms/core"

export interface MediaFolderNode { readonly folder: MediaFolder; readonly children: readonly MediaFolderNode[] }

const byName = (a: MediaFolder, b: MediaFolder) => compareText(a.name, b.name, { sensitivity: "base" })

function childrenByParent(folders: readonly MediaFolder[]): Map<string | null, MediaFolder[]> {
  const knownIds = new Set(folders.map((folder) => folder.id))
  const grouped = new Map<string | null, MediaFolder[]>()
  for (const folder of folders) {
    const parentKey = folder.parentId !== null && knownIds.has(folder.parentId) ? folder.parentId : null
    grouped.set(parentKey, [...(grouped.get(parentKey) ?? []), folder])
  }
  return grouped
}

/** Roots and children sorted by name (base sensitivity). A folder whose parent is missing is a root; cycles are cut. */
export function buildMediaFolderTree(folders: readonly MediaFolder[]): MediaFolderNode[] {
  const grouped = childrenByParent(folders)
  const placed = new Set<string>()

  const buildLevel = (parentKey: string | null): MediaFolderNode[] =>
    [...(grouped.get(parentKey) ?? [])]
      .sort(byName)
      .filter((folder) => !placed.has(folder.id))
      .map((folder) => {
        placed.add(folder.id)
        return { folder, children: buildLevel(folder.id) }
      })

  const roots = buildLevel(null)
  // A corrupt parent cycle has no root: surface each unplaced folder once so none disappears.
  const orphans = [...folders]
    .sort(byName)
    .filter((folder) => !placed.has(folder.id))
    .flatMap((folder) => {
      if (placed.has(folder.id)) return []
      placed.add(folder.id)
      return [{ folder, children: buildLevel(folder.id) }]
    })
  return [...roots, ...orphans]
}

/** The folder and every folder below it: what a folder may not be moved into. */
export function mediaFolderDescendantIds(folders: readonly MediaFolder[], folderId: string): ReadonlySet<string> {
  const grouped = childrenByParent(folders)
  const found = new Set<string>([folderId])
  const queue = [folderId]
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    for (const child of grouped.get(id) ?? []) {
      if (found.has(child.id)) continue
      found.add(child.id)
      queue.push(child.id)
    }
  }
  return found
}

/** Root → folder, from core's `resolveMediaFolderPaths`; [] for the root or an unknown id. */
export function mediaFolderPath(
  folders: readonly MediaFolder[],
  folderId: string | null,
): readonly MediaFolderPathSegment[] {
  if (folderId === null) return []
  return resolveMediaFolderPaths(folders).get(folderId) ?? []
}
