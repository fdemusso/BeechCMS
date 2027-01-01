// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

const URL_VALIDATION_TIMEOUT_MS = 8000

/**
 * Probes whether `url` actually loads as an image by attaching it to an
 * offscreen `Image` and waiting for `load`/`error`. Resolves `false` if
 * neither fires within {@link URL_VALIDATION_TIMEOUT_MS}, so a slow or dead
 * host doesn't hang the UI indefinitely.
 */
export async function canRenderImageUrl(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image()
    let isDone = false
    const cleanup = () => {
      image.onload = null
      image.onerror = null
    }
    const finish = (result: boolean) => {
      if (isDone) return
      isDone = true
      cleanup()
      resolve(result)
    }

    const timeout = globalThis.setTimeout(
      () => finish(false),
      URL_VALIDATION_TIMEOUT_MS
    )

    image.onload = () => {
      globalThis.clearTimeout(timeout)
      finish(true)
    }
    image.onerror = () => {
      globalThis.clearTimeout(timeout)
      finish(false)
    }
    image.src = url
  })
}
