// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"

const settings = vi.hoisted(() => ({ data: undefined as { features: { email: boolean } } | undefined }))

vi.mock("../hooks/use-settings", () => ({ useGeneralSettings: () => settings }))

import { EmailOffNotice } from "./email-off-notice"

describe("EmailOffNotice", () => {
  beforeEach(() => {
    settings.data = undefined
  })

  it("on a site without email says what is missing and links to the guide", () => {
    settings.data = { features: { email: false } }

    render(<EmailOffNotice />)

    expect(screen.getByRole("note")).toHaveTextContent("This site cannot send email")
    expect(screen.getByRole("link", { name: "How to configure email" })).toHaveAttribute(
      "href",
      "https://docs.beechcms.com/build/configure-email",
    )
  })

  it.each([
    ["the site can send email", { features: { email: true } }],
    ["the settings are not loaded", undefined],
  ])("shows nothing when %s", (_cause, data) => {
    settings.data = data

    const { container } = render(<EmailOffNotice />)

    expect(container).toBeEmptyDOMElement()
  })
})
