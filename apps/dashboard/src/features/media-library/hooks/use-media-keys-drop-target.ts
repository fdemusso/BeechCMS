// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState, type DragEvent } from "react"
import { hasDraggedMediaKeys, readDraggedMediaKeys } from "../lib/media-file-display"

/**
 * Handlers that make an element accept library files dragged from the grid or the list. Disabled
 * (no handlers, never "over") when `onDropKeys` is absent. Desktop files never match.
 */
export function useMediaKeysDropTarget(onDropKeys: ((keys: readonly string[]) => void) | undefined) {
  const [isOver, setIsOver] = useState(false)
  if (!onDropKeys) return { isOver: false, handlers: {} }

  const handlers = {
    onDragOver: (event: DragEvent) => {
      if (!hasDraggedMediaKeys(event.dataTransfer)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "move"
      setIsOver(true)
    },
    onDragLeave: () => setIsOver(false),
    onDrop: (event: DragEvent) => {
      if (!hasDraggedMediaKeys(event.dataTransfer)) return
      event.preventDefault()
      setIsOver(false)
      const keys = readDraggedMediaKeys(event.dataTransfer)
      if (keys.length > 0) onDropKeys(keys)
    },
  }
  return { isOver, handlers }
}
