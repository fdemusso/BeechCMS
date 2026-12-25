// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useLayoutEffect, useRef, type RefObject } from "react"

/**
 * Ref holding the `value` of the last committed render, for handlers that fire after an async step
 * and must not read the value they closed over. Read it in handlers, never during render.
 *
 * The write happens on commit, so a render React discards never reaches the ref. It runs on every
 * commit, not only when `value` changes: a handler may have moved the ref ahead with an edit the
 * parent then refused.
 */
export function useLatestRef<T>(value: T): RefObject<T> {
  const ref = useRef(value)
  useLayoutEffect(() => {
    ref.current = value
  })
  return ref
}
