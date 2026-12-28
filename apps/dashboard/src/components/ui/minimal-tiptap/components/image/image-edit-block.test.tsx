// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { Editor } from "@tiptap/react"
import { ImageEditBlock } from "./image-edit-block"

function renderBlock() {
  const setImages = vi.fn()
  const close = vi.fn()
  render(<ImageEditBlock editor={{ commands: { setImages } } as unknown as Editor} close={close} />)
  return { setImages, close, user: userEvent.setup() }
}

const PHOTO = "https://cdn.test/photo.png"

describe("ImageEditBlock", () => {
  it("inserts a link with the text written for it", async () => {
    const { setImages, close, user } = renderBlock()
    await user.type(screen.getByLabelText("Image link"), PHOTO)
    await user.click(screen.getByRole("button", { name: "Continue" }))
    await user.type(screen.getByLabelText("Alt text"), "A beech in autumn")

    await user.click(screen.getByRole("button", { name: "Insert" }))

    expect(setImages).toHaveBeenCalledWith([{ src: PHOTO, alt: "A beech in autumn", decorative: false }])
    expect(close).toHaveBeenCalled()
  })

  it("asks for a text for each of the files chosen together", async () => {
    const { setImages, user } = renderBlock()
    const files = ["one.png", "two.png"].map((name) => new File(["x"], name, { type: "image/png" }))
    await user.upload(screen.getByLabelText("Upload from your computer", { selector: "input" }), files)
    const [first, second] = screen.getAllByLabelText("Alt text")
    await user.type(first, "First")
    await user.type(second, "Second")

    await user.click(screen.getByRole("button", { name: "Insert" }))

    expect(setImages).toHaveBeenCalledWith([
      { src: files[0], alt: "First", decorative: false },
      { src: files[1], alt: "Second", decorative: false },
    ])
  })

  it.each([
    ["marked as decorative", true, { alt: "", decorative: true }],
    ["left without a text", false, { alt: null, decorative: false }],
  ])("an image %s is stored so that the two cases differ", async (_case, decorative, attributes) => {
    const { setImages, user } = renderBlock()
    await user.type(screen.getByLabelText("Image link"), PHOTO)
    await user.click(screen.getByRole("button", { name: "Continue" }))
    if (decorative) await user.click(screen.getByRole("checkbox", { name: "Decorative image" }))

    await user.click(screen.getByRole("button", { name: "Insert" }))

    expect(setImages).toHaveBeenCalledWith([{ src: PHOTO, ...attributes }])
  })

  it("goes back to the choice without inserting anything", async () => {
    const { setImages, close, user } = renderBlock()
    await user.type(screen.getByLabelText("Image link"), PHOTO)
    await user.click(screen.getByRole("button", { name: "Continue" }))

    await user.click(screen.getByRole("button", { name: "Back" }))

    expect(screen.getByLabelText("Image link")).toHaveValue(PHOTO)
    expect(setImages).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
  })
})
