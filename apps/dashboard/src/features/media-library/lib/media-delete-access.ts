// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { MediaLibraryFile } from "@beechcms/core"

export interface MediaDeleteAccess {
  /** users.id of the viewer; null while the profile loads. */
  readonly viewerId: string | null
  readonly deleteOwn: boolean   // media:delete@*
  readonly deleteAny: boolean   // media:delete_any@*
}

/** True when the viewer holds either delete permission. */
export function canDeleteAnyFile(access: MediaDeleteAccess): boolean {
  return access.deleteOwn || access.deleteAny
}

/** True when the viewer may delete this file: deleteAny, or deleteOwn and the viewer uploaded it. */
export function canDeleteFile(file: Pick<MediaLibraryFile, "uploadedBy">, access: MediaDeleteAccess): boolean {
  if (access.deleteAny) return true
  // A file tracked without a session ("") belongs to nobody.
  return access.deleteOwn && access.viewerId !== null && file.uploadedBy !== "" && file.uploadedBy === access.viewerId
}

/** The files of a selection the viewer may not delete (the server would refuse the whole selection). */
export function filesNotDeletable<T extends Pick<MediaLibraryFile, "uploadedBy">>(
  files: readonly T[],
  access: MediaDeleteAccess,
): T[] {
  return files.filter((file) => !canDeleteFile(file, access))
}
