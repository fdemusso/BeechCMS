// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/upload", () => ({ uploadFile: vi.fn() }))

import { fireEvent, screen, waitFor } from "@testing-library/react"
import { renderWithFields } from "@/test/render-with-fields"
import type { Branch } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import { uploadFile } from "@/lib/upload"
import { GroupEdit } from "./edit/group"
import { FieldEditRepeater } from "./edit/repeater/repeater"
import { withSubFieldValue } from "./edit/sub-field-value"
import type { FieldLocalization } from "./types"

const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!

/** A canonical composite with its `alt` localized; the canonical seeds have no localized sub-field. */
function withLocalizedAlt(alias: "cover" | "gallery"): Branch {
  const branch = posts.branches.find((candidate) => candidate.alias === alias)!
  return { ...branch, fields: branch.fields!.map((sub) => (sub.alias === "alt" ? { ...sub, localized: true } : sub)) }
}

const cover = withLocalizedAlt("cover")
const gallery = withLocalizedAlt("gallery")
const CONFIG = { locales: ["it", "en"], defaultLocale: "it" }
const ITALIAN: FieldLocalization = { config: CONFIG, activeLocale: "it" }
const ENGLISH: FieldLocalization = { config: CONFIG, activeLocale: "en" }
const IMAGE_URL = "https://example.com/cover.png"

/** The FieldLabelRow that holds `label`: label, control and notes. */
function rowOf(label: string): HTMLElement {
  return screen.getByText(label).closest<HTMLElement>("div.space-y-2")!
}

function altInput(): HTMLInputElement {
  return rowOf("Alt text").querySelector("input")!
}

describe("GroupEdit with a localized sub-field", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows the active language of alt and the shared image value", () => {
    const value = { image: IMAGE_URL, alt: { it: "Albero", en: "Tree" } }

    const { container } = renderWithFields(<GroupEdit branch={cover} value={value} onChange={vi.fn()} localization={ENGLISH} />)

    expect(altInput()).toHaveValue("Tree")
    expect(container.querySelector(`img[src="${IMAGE_URL}"]`)).not.toBeNull()
  })

  it("emits both languages when English is typed, with Italian unchanged", () => {
    const onChange = vi.fn()
    renderWithFields(<GroupEdit branch={cover} value={{ alt: { it: "Albero" } }} onChange={onChange} localization={ENGLISH} />)

    fireEvent.change(altInput(), { target: { value: "Tree" } })

    expect(onChange).toHaveBeenCalledWith({ alt: { it: "Albero", en: "Tree" } })
  })

  it("keeps an unregistered stored language when another one is typed", () => {
    const onChange = vi.fn()
    renderWithFields(<GroupEdit branch={cover} value={{ alt: { fr: "Arbre" } }} onChange={onChange} localization={ENGLISH} />)

    fireEvent.change(altInput(), { target: { value: "Tree" } })

    expect(onChange).toHaveBeenCalledWith({ alt: { fr: "Arbre", en: "Tree" } })
  })

  it("shows the EN badge on Alt text and none on Image", () => {
    renderWithFields(<GroupEdit branch={cover} value={{}} onChange={vi.fn()} localization={ENGLISH} />)

    expect(screen.getByText("Alt text").closest("label")).toHaveTextContent(/en$/)
    expect(screen.getByText("Image").closest("label")).toHaveTextContent(/^Image$/)
  })

  it("emits the Italian text under English when Copy from default is clicked", () => {
    const onChange = vi.fn()
    renderWithFields(<GroupEdit branch={cover} value={{ alt: { it: "Albero" } }} onChange={onChange} localization={ENGLISH} />)

    fireEvent.click(screen.getByRole("button", { name: /Copy from default \(IT\)/ }))

    expect(onChange).toHaveBeenCalledWith({ alt: { it: "Albero", en: "Albero" } })
  })

  it("shows the missing note without a copy button when read-only", () => {
    renderWithFields(<GroupEdit branch={cover} value={{ alt: { it: "Albero" } }} onChange={vi.fn()} localization={ENGLISH} readOnly />)

    expect(rowOf("Alt text")).toHaveTextContent(/No EN value yet/)
    expect(screen.queryByRole("button", { name: /Copy from default/ })).toBeNull()
  })

  it("edits the default translation and shows no badge with one language", () => {
    const onChange = vi.fn()
    const single: FieldLocalization = { config: { locales: ["it"], defaultLocale: "it" }, activeLocale: "it" }
    renderWithFields(<GroupEdit branch={cover} value={{ alt: { it: "Albero" } }} onChange={onChange} localization={single} />)

    fireEvent.change(altInput(), { target: { value: "Quercia" } })

    expect(onChange).toHaveBeenCalledWith({ alt: { it: "Quercia" } })
    expect(screen.getByText("Alt text").closest("label")).toHaveTextContent(/^Alt text$/)
  })

  it("keeps the English text typed during an upload that ends after the language switch", async () => {
    let finishUpload!: (url: string) => void
    vi.mocked(uploadFile).mockReturnValue(new Promise<string>((resolve) => { finishUpload = resolve }))
    const onChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState<unknown>({ alt: { it: "Albero" } })
      const [localization, setLocalization] = useState(ITALIAN)
      return (
        <>
          <button type="button" onClick={() => setLocalization(ENGLISH)}>switch</button>
          <GroupEdit
            branch={cover}
            value={value}
            localization={localization}
            onChange={(next) => { setValue(next); onChange(next) }}
          />
        </>
      )
    }
    renderWithFields(<Harness />)
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "tree.png", { type: "image/png" })] } })
    fireEvent.click(screen.getByRole("button", { name: "switch" }))
    fireEvent.change(altInput(), { target: { value: "Tree" } })

    finishUpload("/api/media/abc.png")

    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith({ alt: { it: "Albero", en: "Tree" }, image: "/api/media/abc.png" }))
  })
})

describe("FieldEditRepeater with a localized sub-field", () => {
  it("emits English typed in the second row in that row only, with every _id unchanged", () => {
    const rows = [{ _id: "row-1", alt: { it: "Uno" } }, { _id: "row-2", alt: { it: "Due" } }]
    const onChange = vi.fn()
    renderWithFields(<FieldEditRepeater branch={gallery} value={rows} onChange={onChange} localization={ENGLISH} />)

    fireEvent.change(screen.getAllByText("Alt text")[1].closest("div.space-y-2")!.querySelector("input")!, {
      target: { value: "Two" },
    })

    expect(onChange).toHaveBeenCalledWith([rows[0], { _id: "row-2", alt: { it: "Due", en: "Two" } }])
  })

  it("emits the text typed in a row just added under the active language", () => {
    const onChange = vi.fn()
    function Harness() {
      const [value, setValue] = useState<unknown>([])
      return (
        <FieldEditRepeater
          branch={gallery}
          value={value}
          localization={ENGLISH}
          onChange={(next) => { setValue(next); onChange(next) }}
        />
      )
    }
    renderWithFields(<Harness />)
    fireEvent.click(screen.getByRole("button", { name: /Add/ }))

    fireEvent.change(altInput(), { target: { value: "New" } })

    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ alt: { en: "New" } })])
  })
})

describe("withSubFieldValue", () => {
  it("replaces a non-localized value and leaves the input record unmodified", () => {
    const record = { caption: "Old", alt: { it: "Albero" } }

    const result = withSubFieldValue(cover.fields!, record, "caption", "New", ENGLISH)

    expect(result).toEqual({ caption: "New", alt: { it: "Albero" } })
    expect(record).toEqual({ caption: "Old", alt: { it: "Albero" } })
  })
})
