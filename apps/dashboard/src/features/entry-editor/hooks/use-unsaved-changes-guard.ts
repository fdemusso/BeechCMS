// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useBlocker, type Blocker } from "react-router-dom"

export interface UnsavedChangesGuard {
  /** Holds route changes made while the form has unsaved changes. */
  blocker: Blocker
  /** The user asked to close a changed form and has not answered yet. */
  isAsking: boolean
  /** The user asks to close (X, Esc, outside click). `false`: there are unsaved changes, so the prompt is up. */
  requestClose: () => boolean
  stay: () => void
  /** Gives the changes up. `true`: the caller still has to close; `false`: the held route change does it. */
  leave: () => boolean
  /** The editor is done with the form (saved, published, discarded, deleted): closing it asks nothing. */
  release: () => void
  /** The form was changed again: closing it asks. */
  arm: () => void
}

/**
 * Keeps unsaved changes from being lost. A route blocker alone is not enough: a host that keeps the dialog in
 * local state changes no route when it closes it.
 */
export function useUnsavedChangesGuard(isDirty: boolean): UnsavedChangesGuard {
  // A ref: the editor closes in the same tick it releases, before any re-render.
  const releasedRef = React.useRef(false)
  const blocker = useBlocker(() => isDirty && !releasedRef.current)
  const [isAsking, setIsAsking] = React.useState(false)

  const release = React.useCallback(() => {
    releasedRef.current = true
    setIsAsking(false)
  }, [])
  const arm = React.useCallback(() => {
    releasedRef.current = false
  }, [])

  const requestClose = () => {
    if (!isDirty || releasedRef.current) return true
    setIsAsking(true)
    return false
  }

  const stay = () => {
    setIsAsking(false)
    blocker.reset?.()
  }

  const leave = () => {
    if (blocker.state === "blocked") {
      setIsAsking(false)
      blocker.proceed?.()
      return false
    }
    release()
    return true
  }

  return { blocker, isAsking, requestClose, stay, leave, release, arm }
}
