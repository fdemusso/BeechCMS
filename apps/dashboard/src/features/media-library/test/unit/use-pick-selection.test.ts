// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { useState } from "react"
import type { MediaLibraryFile } from "@beechcms/core"
import type { MediaLibraryPickMode } from "../../components/media-library-browser"
import { usePickSelection } from "../../hooks/use-pick-selection"
import type { MediaLibraryConstraint, MediaPickedFile } from "../../lib/media-picker"

const CONSTRAINT: MediaLibraryConstraint = { accept: "any", maxBytes: 5 * 1024 * 1024 }

function file(name: string): MediaLibraryFile {
  return {
    key: `1700000000-ab12cd34-${name}`,
    url: `/api/media/1700000000-ab12cd34-${name}`,
    name,
    displayName: null,
    filename: name,
    mimeType: "image/png",
    type: "image",
    sizeBytes: 2048,
    uploadedBy: "",
    createdAt: 1700000000,
    folderId: null,
    folderPath: [],
    usageCount: null,
  }
}

const picked = (source: MediaLibraryFile): MediaPickedFile => ({ key: source.key, url: source.url, name: source.name })

const [alpha, bravo, charlie, delta, echo] = ["alpha.png", "bravo.png", "charlie.png", "delta.png", "echo.png"].map(file)

/** The hook is controlled, so the harness owns the picked list the way the dialog does. */
function renderPick(selection: MediaLibraryPickMode["selection"], initialFiles: readonly MediaLibraryFile[]) {
  return renderHook(
    ({ files }: { files: readonly MediaLibraryFile[] }) => {
      const [chosen, setChosen] = useState<readonly MediaPickedFile[]>([])
      const pick: MediaLibraryPickMode = { selection, constraint: CONSTRAINT, picked: chosen, onPickedChange: setChosen }
      return { chosen, pickSelection: usePickSelection(pick, files) }
    },
    { initialProps: { files: initialFiles } },
  )
}

describe("usePickSelection", () => {
  it("single: picking replaces the pick, and picking the picked file empties it", () => {
    const { result } = renderPick("single", [alpha, bravo])

    act(() => result.current.pickSelection.toggle(alpha.key))
    act(() => result.current.pickSelection.toggle(bravo.key, { range: true }))
    const afterReplace = result.current.chosen
    act(() => result.current.pickSelection.toggle(bravo.key))

    expect(afterReplace).toEqual([picked(bravo)])
    expect(result.current.chosen).toEqual([])
  })

  it("multiple: toggling appends or removes and keeps the pick order", () => {
    const { result } = renderPick("multiple", [alpha, bravo, charlie])

    act(() => result.current.pickSelection.toggle(charlie.key))
    act(() => result.current.pickSelection.toggle(alpha.key))
    act(() => result.current.pickSelection.toggle(bravo.key))
    const afterThree = result.current.chosen
    act(() => result.current.pickSelection.toggle(alpha.key))

    expect(afterThree).toEqual([picked(charlie), picked(alpha), picked(bravo)])
    expect(result.current.chosen).toEqual([picked(charlie), picked(bravo)])
  })

  it("multiple: a range appends the displayed files between anchor and target in display order", () => {
    const { result } = renderPick("multiple", [alpha, bravo, charlie, delta, echo])
    act(() => result.current.pickSelection.toggle(delta.key))

    act(() => result.current.pickSelection.toggle(bravo.key, { range: true }))

    expect(result.current.chosen).toEqual([picked(delta), picked(bravo), picked(charlie)])
  })

  it("keeps files picked in another folder when the displayed files change", () => {
    const { result, rerender } = renderPick("multiple", [alpha, bravo])
    act(() => result.current.pickSelection.toggle(alpha.key))

    rerender({ files: [charlie, delta] })
    act(() => result.current.pickSelection.toggle(delta.key))

    expect([...result.current.pickSelection.selected]).toEqual([alpha.key, delta.key])
    expect(result.current.chosen).toEqual([picked(alpha), picked(delta)])
  })

  it("selectAll appends only files not yet picked, and does nothing in single mode", () => {
    const multiple = renderPick("multiple", [alpha, bravo, charlie])
    const single = renderPick("single", [alpha, bravo, charlie])
    act(() => multiple.result.current.pickSelection.toggle(bravo.key))

    act(() => multiple.result.current.pickSelection.selectAll([alpha.key, bravo.key, charlie.key]))
    act(() => single.result.current.pickSelection.selectAll([alpha.key, bravo.key, charlie.key]))

    expect(multiple.result.current.chosen).toEqual([picked(bravo), picked(alpha), picked(charlie)])
    expect(single.result.current.chosen).toEqual([])
  })
})
