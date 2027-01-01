// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ElementDimensions } from "./hooks/use-drag-resize"

/** The size of an image the author has not resized: its own, reduced to what fits. An unknown limit is ignored. */
export function fitImage(natural: ElementDimensions, maxWidth: number, maxHeight: number): ElementDimensions {
  const widthScale = maxWidth > 0 ? maxWidth / natural.width : 1
  const scale = Math.min(1, widthScale, maxHeight / natural.height)
  return { width: Math.round(natural.width * scale), height: Math.round(natural.height * scale) }
}
