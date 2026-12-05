// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import { QrCode } from "./qr-code"

const modulesPath = (container: HTMLElement) => container.querySelector("path")?.getAttribute("d")

describe("QrCode", () => {
  it("renders one image named by its label", () => {
    render(<QrCode value="otpauth://totp/Beech:ada?secret=ABC" label="Scan with your authenticator" />)

    const image = screen.getByRole("img", { name: "Scan with your authenticator" })

    expect(screen.getAllByRole("img")).toHaveLength(1)
    expect(image.tagName.toLowerCase()).toBe("svg")
  })

  it("draws the same path for the same value and another path for another value", () => {
    const first = render(<QrCode value="otpauth://totp/Beech:ada?secret=AAA" label="QR" />)
    const sameValue = render(<QrCode value="otpauth://totp/Beech:ada?secret=AAA" label="QR" />)
    const otherValue = render(<QrCode value="otpauth://totp/Beech:ada?secret=BBB" label="QR" />)

    const paths = [first, sameValue, otherValue].map(({ container }) => modulesPath(container))

    expect(paths[0]).toBeTruthy()
    expect(paths[1]).toBe(paths[0])
    expect(paths[2]).not.toBe(paths[0])
  })
})
