// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import type { Branch } from "@beechcms/core"
import { LocalizedOptionsForm } from "@/components/fields/edit/repeater/repeater-branch-options"
import { withoutIneligibleLocalized } from "@/components/fields/edit/repeater/repeater-localization"

const PLAIN_GROUP: Branch = { id: "br_10", alias: "cover", label: "Cover", type: "group" }

describe("LocalizedOptionsForm", () => {
  it("a top-level text branch gets an enabled Localized toggle that sets localized: true", () => {
    const branch: Branch = { id: "br_01", alias: "title", label: "Title", type: "text" }
    const onChange = vi.fn()
    render(<LocalizedOptionsForm branch={branch} onChange={onChange} isExisting={false} />)

    fireEvent.click(screen.getByRole("switch", { name: "Localized" }))

    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ localized: true }))
  })

  it("unchecking removes the localized key instead of writing false", () => {
    const branch: Branch = { id: "br_01", alias: "title", label: "Title", type: "text", localized: true }
    const onChange = vi.fn()
    render(<LocalizedOptionsForm branch={branch} onChange={onChange} isExisting={false} />)

    fireEvent.click(screen.getByRole("switch", { name: "Localized" }))

    expect(onChange.mock.calls[0][0]).not.toHaveProperty("localized")
  })

  it("the toggle is disabled on a confidential field and on the sub-field of a confidential container", () => {
    const confidentialGroup: Branch = {
      id: "br_10", alias: "cover", label: "Cover", type: "group", policies: { classification: "confidential" },
    }
    const cases: Array<{ branch: Branch; container?: Branch }> = [
      {
        branch: { id: "br_01", alias: "title", label: "Title", type: "text" },
        container: confidentialGroup,
      },
      {
        branch: {
          id: "br_02",
          alias: "notes",
          label: "Notes",
          type: "text",
          policies: { classification: "confidential" },
        },
      },
    ]

    for (const { branch, container } of cases) {
      const { unmount } = render(
        <LocalizedOptionsForm branch={branch} onChange={vi.fn()} container={container} isExisting={false} />
      )

      expect(screen.getByRole("switch", { name: "Localized" })).toBeDisabled()

      unmount()
    }
  })

  it("a text sub-field of a plain group gets an enabled toggle that sets localized: true", () => {
    const branch: Branch = { id: "br_01", alias: "alt", label: "Alt text", type: "text" }
    const onChange = vi.fn()
    render(<LocalizedOptionsForm branch={branch} onChange={onChange} container={PLAIN_GROUP} isExisting={false} />)

    fireEvent.click(screen.getByRole("switch", { name: "Localized" }))

    expect(onChange).toHaveBeenCalledWith({ ...branch, localized: true })
  })

  it("a sub-field of a confidential group shows the container reason", () => {
    const branch: Branch = { id: "br_01", alias: "alt", label: "Alt text", type: "text" }
    const container: Branch = { ...PLAIN_GROUP, policies: { classification: "confidential" } }

    render(<LocalizedOptionsForm branch={branch} onChange={vi.fn()} container={container} isExisting={false} />)

    expect(screen.getByText(/its sub-fields can't be localized/)).toBeInTheDocument()
  })

  it("turning localization off on a stored sub-field of a table with entries warns that such entries can't be saved", () => {
    const branch: Branch = { id: "br_01", alias: "alt", label: "Alt text", type: "text", localized: true }
    render(<LocalizedOptionsForm branch={branch} onChange={vi.fn()} container={PLAIN_GROUP} isExisting tableEmpty={false} />)

    fireEvent.click(screen.getByRole("switch", { name: "Localized" }))

    expect(screen.getByRole("status")).toHaveTextContent(/can't be saved/)
  })

  it("turning it off on a new sub-field shows no warning", () => {
    const branch: Branch = { id: "br_new_1", alias: "alt", label: "Alt text", type: "text", localized: true }
    render(<LocalizedOptionsForm branch={branch} onChange={vi.fn()} container={PLAIN_GROUP} isExisting={false} tableEmpty={false} />)

    fireEvent.click(screen.getByRole("switch", { name: "Localized" }))

    expect(screen.queryByRole("status")).toBeNull()
  })

  it("a number branch renders no Localized toggle", () => {
    const branch: Branch = { id: "br_01", alias: "count", label: "Count", type: "number" }
    const { container } = render(
      <LocalizedOptionsForm branch={branch} onChange={vi.fn()} isExisting={false} />
    )

    expect(container).toBeEmptyDOMElement()
  })

  it("unchecking a persisted branch of a table with entries warns that translations stay stored", () => {
    const branch: Branch = { id: "br_01", alias: "title", label: "Title", type: "text", localized: true }
    render(<LocalizedOptionsForm branch={branch} onChange={vi.fn()} isExisting tableEmpty={false} />)

    fireEvent.click(screen.getByRole("switch", { name: "Localized" }))

    expect(screen.getByRole("status")).toBeInTheDocument()
  })
})

describe("withoutIneligibleLocalized", () => {
  it("drops localized when a type or classification change makes it illegal", () => {
    const cases: Array<{ branch: Branch; container?: Branch }> = [
      { branch: { id: "br_01", alias: "title", label: "Title", type: "number", localized: true } },
      {
        branch: {
          id: "br_02",
          alias: "notes",
          label: "Notes",
          type: "text",
          localized: true,
          policies: { classification: "restricted" },
        },
      },
      {
        branch: { id: "br_03", alias: "sub", label: "Sub", type: "text", localized: true },
        container: { ...PLAIN_GROUP, policies: { classification: "restricted" } },
      },
    ]

    for (const { branch, container } of cases) {
      const result = withoutIneligibleLocalized(branch, container)

      expect(result).not.toHaveProperty("localized")
    }
  })

  it("returns the same branch when localization stays legal", () => {
    const branch: Branch = { id: "br_01", alias: "title", label: "Title", type: "text", localized: true }

    const result = withoutIneligibleLocalized(branch)

    expect(result).toBe(branch)
  })

  it("drops localized from the sub-fields of a group made confidential and keeps their other properties", () => {
    const alt: Branch = { id: "br_01", alias: "alt", label: "Alt text", type: "text", localized: true, hint: "h" }
    const group: Branch = { ...PLAIN_GROUP, fields: [alt], policies: { classification: "confidential" } }

    const result = withoutIneligibleLocalized(group)

    expect(result.fields).toEqual([{ id: "br_01", alias: "alt", label: "Alt text", type: "text", hint: "h" }])
  })

  it("returns the same group when its storage is plain", () => {
    const group: Branch = {
      ...PLAIN_GROUP,
      fields: [{ id: "br_01", alias: "alt", label: "Alt text", type: "text", localized: true }],
    }

    const result = withoutIneligibleLocalized(group)

    expect(result).toBe(group)
  })
})
