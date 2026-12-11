// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useCallback, useMemo, useRef, useState } from "react"

export interface FileSelection {
  readonly selected: ReadonlySet<string>
  /** Plain click toggles one key; with `range`, selects every key between the last toggled one and this one. */
  readonly toggle: (key: string, options?: { range: boolean }) => void
  readonly selectAll: (keys: readonly string[]) => void
  readonly clear: () => void
}

interface SelectionState {
  readonly resetToken: string
  readonly keys: ReadonlySet<string>
}

const EMPTY_KEYS: ReadonlySet<string> = new Set()

/** `orderedKeys` is the display order (needed for ranges). The selection empties whenever `resetToken` changes. */
export function useFileSelection(orderedKeys: readonly string[], resetToken: string): FileSelection {
  const [state, setState] = useState<SelectionState>({ resetToken, keys: EMPTY_KEYS })
  const lastToggledKey = useRef<string | null>(null)

  const selected = useMemo(() => {
    if (state.resetToken !== resetToken) return EMPTY_KEYS
    const displayed = new Set(orderedKeys)
    return new Set([...state.keys].filter((key) => displayed.has(key)))
  }, [state, resetToken, orderedKeys])

  const update = useCallback(
    (next: (current: ReadonlySet<string>) => ReadonlySet<string>) =>
      setState((previous) => ({
        resetToken,
        keys: next(previous.resetToken === resetToken ? previous.keys : EMPTY_KEYS),
      })),
    [resetToken],
  )

  const toggle = useCallback(
    (key: string, options?: { range: boolean }) => {
      const anchor = lastToggledKey.current
      const anchorIndex = anchor === null ? -1 : orderedKeys.indexOf(anchor)
      const keyIndex = orderedKeys.indexOf(key)
      lastToggledKey.current = key
      if (options?.range && anchorIndex !== -1 && keyIndex !== -1) {
        const rangeKeys = orderedKeys.slice(Math.min(anchorIndex, keyIndex), Math.max(anchorIndex, keyIndex) + 1)
        update((current) => new Set([...current, ...rangeKeys]))
        return
      }
      update((current) => {
        const next = new Set(current)
        if (!next.delete(key)) next.add(key)
        return next
      })
    },
    [orderedKeys, update],
  )

  const selectAll = useCallback((keys: readonly string[]) => update(() => new Set(keys)), [update])

  const clear = useCallback(() => {
    lastToggledKey.current = null
    update(() => EMPTY_KEYS)
  }, [update])

  return { selected, toggle, selectAll, clear }
}
