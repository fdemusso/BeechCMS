// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { renderHook } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { useFolderPathLabel } from "../../hooks/use-folder-path-label"

describe("useFolderPathLabel", () => {
  it("joins the folders from the root down", () => {
    const { result } = renderHook(() => useFolderPathLabel())

    const label = result.current({ folderPath: [{ id: "a", name: "Press" }, { id: "b", name: "2026" }] })

    expect(label).toBe("Press / 2026")
  })

  it("names the library root for a file outside every folder", () => {
    const { result } = renderHook(() => useFolderPathLabel())

    const label = result.current({ folderPath: [] })

    expect(label).not.toBe("")
  })
})
