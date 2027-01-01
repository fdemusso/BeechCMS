// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { DragEvent, HTMLAttributes } from "react"
import { hasDraggedMediaKeys, readDraggedMediaKeys } from "./media-file-display"

/**
 * Handlers that make a folder row accept dragged library files. The highlight is a data attribute on the row
 * itself, so hovering a target never re-renders the table.
 */
export function folderDropProps(onDropKeys: (keys: readonly string[]) => void): HTMLAttributes<HTMLTableRowElement> {
  return {
    onDragOver: (event: DragEvent<HTMLTableRowElement>) => {
      if (!hasDraggedMediaKeys(event.dataTransfer)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "move"
      event.currentTarget.dataset.dropOver = "true"
    },
    onDragLeave: (event: DragEvent<HTMLTableRowElement>) => {
      delete event.currentTarget.dataset.dropOver
    },
    onDrop: (event: DragEvent<HTMLTableRowElement>) => {
      if (!hasDraggedMediaKeys(event.dataTransfer)) return
      event.preventDefault()
      delete event.currentTarget.dataset.dropOver
      const keys = readDraggedMediaKeys(event.dataTransfer)
      if (keys.length > 0) onDropKeys(keys)
    },
  }
}
