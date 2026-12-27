// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, describe, expect, it } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { Editor, EditorContent } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Image } from "./image"

const SRC = "https://cdn.test/photo.png"

describe("Image alt text in the editor", () => {
  let editor: Editor

  afterEach(() => {
    editor.destroy()
  })

  /** Renders the real node view and loads its image: the actions appear only on a loaded one. */
  async function openImage(attrs: Record<string, unknown> = {}, editable = true) {
    editor = new Editor({
      editable,
      extensions: [StarterKit, Image],
      content: { type: "doc", content: [{ type: "image", attrs: { src: SRC, ...attrs } }] },
    })
    const { container } = render(<TooltipProvider><EditorContent editor={editor} /></TooltipProvider>)
    await screen.findByRole("button", { name: /View image|Open menu/ })
    fireEvent.load(container.querySelector("img")!)
  }

  const storedImage = () => editor.getJSON().content?.[0].attrs

  async function chooseEditAltText(user: ReturnType<typeof userEvent.setup>) {
    const menu = screen.queryByRole("button", { name: "Open menu" })
    if (menu) await user.click(menu)
    await user.click(await screen.findByRole(menu ? "menuitem" : "button", { name: "Edit alt text" }))
  }

  it("loading an image leaves a missing text missing", async () => {
    await openImage()

    expect(storedImage()).toMatchObject({ alt: null, decorative: false })
  })

  it("stores the text written from the menu of the image", async () => {
    const user = userEvent.setup()
    await openImage({ alt: "Old" })
    await chooseEditAltText(user)
    await user.clear(screen.getByLabelText("Alt text"))
    await user.type(screen.getByLabelText("Alt text"), "New")

    await user.click(screen.getByRole("button", { name: "Save" }))

    expect(storedImage()).toMatchObject({ alt: "New", decorative: false })
  })

  it("shows a decorative image as such, and a text can replace it", async () => {
    const user = userEvent.setup()
    await openImage({ alt: "", decorative: true })
    await chooseEditAltText(user)
    expect(screen.getByLabelText("Alt text")).toBeDisabled()
    await user.click(screen.getByRole("checkbox", { name: "Decorative image" }))
    await user.type(screen.getByLabelText("Alt text"), "A map")

    await user.click(screen.getByRole("button", { name: "Save" }))

    expect(storedImage()).toMatchObject({ alt: "A map", decorative: false })
  })

  it("a read-only editor offers no action to change the text", async () => {
    const user = userEvent.setup()
    await openImage({}, false)
    const menu = screen.queryByRole("button", { name: "Open menu" })

    if (menu) await user.click(menu)

    expect(screen.queryByText("Edit alt text")).toBeNull()
    expect(screen.queryByRole("button", { name: "Edit alt text" })).toBeNull()
  })

  it("keeps the decorative mark through the HTML of the clipboard, and does not guess it from an empty alt", () => {
    editor = new Editor({ extensions: [StarterKit, Image], content: { type: "doc", content: [{ type: "image", attrs: { src: SRC, alt: "", decorative: true } }] } })
    const copied = editor.getHTML()

    editor.commands.setContent(`${copied}<img src="${SRC}" alt="">`)

    expect(editor.getJSON().content?.filter(({ type }) => type === "image").map(({ attrs }) => attrs?.decorative)).toEqual([true, false])
  })
})
