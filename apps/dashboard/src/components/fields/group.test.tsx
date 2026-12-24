// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/upload", () => ({ uploadFile: vi.fn() }))

import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { Branch } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import { getDisplayComponent, getEditComponent } from "@/components/fields"
import { GroupEdit } from "./edit/group"
import { GroupDisplay } from "./display/group"
import { uploadFile } from "@/lib/upload"

const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
const cover = posts.branches.find((branch) => branch.alias === "cover")!
const IMAGE_URL = "https://example.com/cover.png"

/** The FieldLabelRow that holds `label`: label, control and error line. */
function rowOf(label: string): HTMLElement {
  return screen.getByText(label).closest<HTMLElement>("div.space-y-2")!
}

describe("GroupEdit", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows a labelled control for every declared sub-field of the cover group", () => {
    render(<GroupEdit branch={cover} value={{}} onChange={vi.fn()} />)

    expect(screen.getByText("Image")).toBeInTheDocument()
    expect(screen.getByText("Alt text")).toBeInTheDocument()
    expect(screen.getByText("Caption")).toBeInTheDocument()
  })

  it("marks Image and Alt text as required and Caption as optional", () => {
    render(<GroupEdit branch={cover} value={{}} onChange={vi.fn()} />)

    expect(screen.getByText("Image").closest("label")!.querySelector("svg")).not.toBeNull()
    expect(screen.getByText("Alt text").closest("label")!.querySelector("svg")).not.toBeNull()
    expect(screen.getByText("Caption").closest("label")!.querySelector("svg")).toBeNull()
  })

  it("emits the whole object keeping the Image value when Alt text is typed", () => {
    const onChange = vi.fn()
    render(<GroupEdit branch={cover} value={{ image: IMAGE_URL, alt: "" }} onChange={onChange} />)

    fireEvent.change(rowOf("Alt text").querySelector("input")!, { target: { value: "A tree" } })

    expect(onChange).toHaveBeenCalledWith({ image: IMAGE_URL, alt: "A tree" })
  })

  it("treats an array value as an empty group and emits an object on the first edit", () => {
    const onChange = vi.fn()
    render(<GroupEdit branch={cover} value={["not", "a", "group"]} onChange={onChange} />)

    fireEvent.change(rowOf("Alt text").querySelector("input")!, { target: { value: "A tree" } })

    expect(onChange).toHaveBeenCalledWith({ alt: "A tree" })
  })

  it("shows the alt error under Alt text and nothing under Image", () => {
    render(<GroupEdit branch={cover} value={{}} onChange={vi.fn()} errors={{ alt: "Alt is required" }} />)

    expect(rowOf("Alt text")).toHaveTextContent("Alt is required")
    expect(rowOf("Image")).not.toHaveTextContent("Alt is required")
  })

  it("forwards disabled to the sub-field editors that honour it", () => {
    // The canonical cover has no boolean sub-field, and text/media editors ignore `disabled` by design.
    const withFlag = { ...cover, fields: [...(cover.fields ?? []), { id: "br_99", alias: "featured", label: "Featured", type: "boolean" }] } as Branch

    render(<GroupEdit branch={withFlag} value={{ featured: true }} onChange={vi.fn()} disabled />)

    expect(screen.getByRole("checkbox")).toBeDisabled()
  })

  it("keeps the Alt text typed while the image is still uploading", async () => {
    let finishUpload!: (url: string) => void
    vi.mocked(uploadFile).mockReturnValue(new Promise<string>((resolve) => { finishUpload = resolve }))
    const onChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState<unknown>({})
      return <GroupEdit branch={cover} value={value} onChange={(next) => { setValue(next); onChange(next) }} />
    }
    render(<Harness />)
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "tree.png", { type: "image/png" })] } })
    fireEvent.change(rowOf("Alt text").querySelector("input")!, { target: { value: "A tree" } })

    finishUpload("/api/media/abc.png")

    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith({ alt: "A tree", image: "/api/media/abc.png" }))
  })

  it("shows the empty note for a group with no declared sub-fields", () => {
    const malformed = { ...cover, fields: [] } as Branch

    render(<GroupEdit branch={malformed} value={{}} onChange={vi.fn()} />)

    expect(screen.getByText("No sub-fields")).toBeInTheDocument()
  })
})

describe("GroupDisplay", () => {
  it.each([
    ["null", null],
    ["a group whose sub-fields are all empty", { image: "", alt: "", caption: "" }],
  ])("shows a dash for %s", (_name, value) => {
    render(<GroupDisplay branch={cover} value={value} />)

    expect(screen.getByText("-")).toBeInTheDocument()
  })

  it("shows the image thumbnail and the alt text of a filled cover, never JSON", () => {
    const { container } = render(<GroupDisplay branch={cover} value={{ image: IMAGE_URL, alt: "A tree" }} />)

    expect(container.querySelector('[data-slot="avatar"]')).not.toBeNull()
    expect(screen.getByText("A tree")).toBeInTheDocument()
    expect(container).not.toHaveTextContent("{")
  })

  it("shows the first filled text when no file is set", () => {
    render(<GroupDisplay branch={cover} value={{ caption: "Only a caption" }} />)

    expect(screen.getByText("Only a caption")).toBeInTheDocument()
  })
})

describe("field registry", () => {
  it("resolves group to GroupEdit and GroupDisplay", () => {
    expect(getEditComponent("group")).toBe(GroupEdit)
    expect(getDisplayComponent("group")).toBe(GroupDisplay)
  })
})
