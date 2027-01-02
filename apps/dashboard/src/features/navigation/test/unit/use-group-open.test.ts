// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { useGroupOpen } from "../../hooks/use-group-open"

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe("useGroupOpen", () => {
  it("starts open when nothing is stored", () => {
    const { result } = renderHook(() => useGroupOpen("Blog"))

    expect(result.current[0]).toBe(true)
  })

  it("remembers a closed group, and only that one", () => {
    const first = renderHook(() => useGroupOpen("Blog"))

    act(() => first.result.current[1](false))
    const again = renderHook(() => useGroupOpen("Blog"))
    const other = renderHook(() => useGroupOpen("Shop"))

    expect(again.result.current[0]).toBe(false)
    expect(other.result.current[0]).toBe(true)
  })

  it("still opens and closes when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied") })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied") })
    const { result } = renderHook(() => useGroupOpen("Blog"))
    const initial = result.current[0]

    act(() => result.current[1](false))

    expect(initial).toBe(true)
    expect(result.current[0]).toBe(false)
  })
})
