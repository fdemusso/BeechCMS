// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { DragEvent } from "react"
import { describe, expect, it, vi } from "vitest"
import { folderDropProps } from "../../lib/folder-drop-props"
import { MEDIA_KEYS_DRAG_TYPE } from "../../lib/media-file-display"

function dragOver(row: HTMLTableRowElement, types: string[], payload = "") {
  const event = {
    currentTarget: row,
    dataTransfer: { types, getData: () => payload, dropEffect: "none" },
    preventDefault: vi.fn(),
  }
  return { event: event as unknown as DragEvent<HTMLTableRowElement>, preventDefault: event.preventDefault }
}

describe("folderDropProps", () => {
  it("accepts library files and highlights the row", () => {
    const row = document.createElement("tr")
    const { event, preventDefault } = dragOver(row, [MEDIA_KEYS_DRAG_TYPE])

    folderDropProps(vi.fn()).onDragOver?.(event)

    expect(preventDefault).toHaveBeenCalledOnce()
    expect(row.dataset.dropOver).toBe("true")
  })

  it("ignores files dragged from the desktop", () => {
    const onDropKeys = vi.fn()
    const row = document.createElement("tr")
    const { event, preventDefault } = dragOver(row, ["Files"])
    const props = folderDropProps(onDropKeys)

    props.onDragOver?.(event)
    props.onDrop?.(event)

    expect(preventDefault).not.toHaveBeenCalled()
    expect(row.dataset.dropOver).toBeUndefined()
    expect(onDropKeys).not.toHaveBeenCalled()
  })

  it("reports the dropped keys and clears the highlight", () => {
    const onDropKeys = vi.fn()
    const row = document.createElement("tr")
    row.dataset.dropOver = "true"
    const { event } = dragOver(row, [MEDIA_KEYS_DRAG_TYPE], JSON.stringify(["a.png", "b.png"]))

    folderDropProps(onDropKeys).onDrop?.(event)

    expect(onDropKeys).toHaveBeenCalledWith(["a.png", "b.png"])
    expect(row.dataset.dropOver).toBeUndefined()
  })

  it("reports nothing when the dropped payload is unreadable", () => {
    const onDropKeys = vi.fn()
    const { event } = dragOver(document.createElement("tr"), [MEDIA_KEYS_DRAG_TYPE], "{")

    folderDropProps(onDropKeys).onDrop?.(event)

    expect(onDropKeys).not.toHaveBeenCalled()
  })
})
