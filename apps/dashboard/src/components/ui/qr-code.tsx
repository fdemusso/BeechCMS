// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useMemo } from "react"
import { encode } from "uqr"

import { cn } from "@/lib/utils"

export interface QrCodeProps {
  /** The text to encode (an `otpauth://` URI). Encoded in the browser; never sent anywhere. */
  readonly value: string
  /** Accessible name: what the code is for. */
  readonly label: string
  readonly className?: string
}

/** One `M{x} {y}h1v1h-1z` square per dark module. */
function buildModulesPath(modules: boolean[][]): string {
  const squares: string[] = []
  modules.forEach((row, y) => {
    row.forEach((isDark, x) => {
      if (isDark) squares.push(`M${x} ${y}h1v1h-1z`)
    })
  })
  return squares.join("")
}

/** Locally encoded QR code, dark-on-light in both themes so it stays scannable. */
export function QrCode({ value, label, className }: QrCodeProps) {
  const { size, path } = useMemo(() => {
    const { size, data } = encode(value, { ecc: "M", border: 4 })
    return { size, path: buildModulesPath(data) }
  }, [value])

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className={cn("size-48 rounded-lg", className)}
    >
      {/* design-ok: a QR code must stay dark-on-light in both themes to be scannable */}
      <rect width={size} height={size} className="fill-white" />
      {/* design-ok: a QR code must stay dark-on-light in both themes to be scannable */}
      <path d={path} className="fill-black" />
    </svg>
  )
}
