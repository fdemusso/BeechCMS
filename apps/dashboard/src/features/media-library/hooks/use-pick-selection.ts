// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useMemo, useRef } from "react"
import type { MediaLibraryFile } from "@beechcms/core"
import type { MediaLibraryPickMode } from "../components/media-library-browser"
import type { MediaPickedFile } from "../lib/media-picker"
import type { FileSelection } from "./use-file-selection"

const EMPTY_KEYS: ReadonlySet<string> = new Set()
const INERT_SELECTION: FileSelection = {
  selected: EMPTY_KEYS,
  toggle: () => undefined,
  selectAll: () => undefined,
  clear: () => undefined,
}

const toPickedFile = (file: MediaLibraryFile): MediaPickedFile => ({ key: file.key, url: file.url, name: file.name })

/** A FileSelection over the picker's chosen files. `files` are the files on screen, in display order. */
export function usePickSelection(
  pick: MediaLibraryPickMode | undefined,
  files: readonly MediaLibraryFile[],
): FileSelection {
  const lastToggledKey = useRef<string | null>(null)
  const picked = pick?.picked
  const selection = pick?.selection
  const onPickedChange = pick?.onPickedChange

  return useMemo(() => {
    if (!picked || !selection || !onPickedChange) return INERT_SELECTION
    const pickedKeys = new Set(picked.map((file) => file.key))
    const appendUnpicked = (candidates: readonly MediaLibraryFile[]) => {
      const additions = candidates.filter((file) => !pickedKeys.has(file.key)).map(toPickedFile)
      if (additions.length > 0) onPickedChange([...picked, ...additions])
    }

    const toggle: FileSelection["toggle"] = (key, options) => {
      const file = files.find((candidate) => candidate.key === key)
      if (!file) return
      const anchorKey = lastToggledKey.current
      lastToggledKey.current = key

      if (selection === "single") {
        onPickedChange(pickedKeys.has(key) ? [] : [toPickedFile(file)])
        return
      }
      const anchorIndex = anchorKey === null ? -1 : files.findIndex((candidate) => candidate.key === anchorKey)
      if (options?.range && anchorIndex !== -1) {
        const keyIndex = files.indexOf(file)
        appendUnpicked(files.slice(Math.min(anchorIndex, keyIndex), Math.max(anchorIndex, keyIndex) + 1))
        return
      }
      if (pickedKeys.has(key)) onPickedChange(picked.filter((candidate) => candidate.key !== key))
      else onPickedChange([...picked, toPickedFile(file)])
    }

    const selectAll: FileSelection["selectAll"] = (keys) => {
      if (selection === "single") return
      const wanted = new Set(keys)
      appendUnpicked(files.filter((file) => wanted.has(file.key)))
    }

    const clear = () => {
      lastToggledKey.current = null
      onPickedChange([])
    }

    return { selected: pickedKeys, toggle, selectAll, clear }
  }, [picked, selection, onPickedChange, files])
}
