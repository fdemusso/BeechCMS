// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import {
  MEDIA_LIBRARY_TYPES,
  mediaLibraryTypeForAccept,
  type FileAccept,
  type MediaLibraryType,
} from "@beechcms/core"

/** What a picker's field allows. The listing and the upload queue both apply it. */
export interface MediaLibraryConstraint {
  readonly accept: FileAccept
  /** The field's maxSize in bytes. */
  readonly maxBytes: number
}

/** A chosen file: the key identifies it, the URL is what the field stores. */
export interface MediaPickedFile {
  readonly key: string
  readonly url: string
  readonly name: string
}

/** The types the toolbar may offer under a constraint: one type for image or document fields, all for `any`. */
export function constraintTypes(constraint: MediaLibraryConstraint): readonly MediaLibraryType[] {
  const constrainedType = mediaLibraryTypeForAccept(constraint.accept)
  return constrainedType === null ? MEDIA_LIBRARY_TYPES : [constrainedType]
}
