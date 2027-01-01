// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { renderHook, waitFor, act } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { gravatarUrl } from "@/lib/gravatar"
import { useGravatarUrl } from "./use-gravatar-url"

vi.mock("@/lib/gravatar", () => ({ gravatarUrl: vi.fn() }))

const mockGravatarUrl = vi.mocked(gravatarUrl)

function deferred() {
  let resolve!: (url: string | null) => void
  const promise = new Promise<string | null>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe("useGravatarUrl", () => {
  beforeEach(() => {
    mockGravatarUrl.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("returns the address of the email", async () => {
    mockGravatarUrl.mockResolvedValue("https://avatar/ada")

    const { result } = renderHook(() => useGravatarUrl("ada@example.com"))

    await waitFor(() => expect(result.current).toBe("https://avatar/ada"))
  })

  it("stays empty when the address cannot be computed", async () => {
    mockGravatarUrl.mockRejectedValue(new Error("no subtle"))

    const { result } = renderHook(() => useGravatarUrl("ada@example.com"))
    await act(async () => {})

    expect(result.current).toBe("")
  })

  it("ignores a late answer for the previous email", async () => {
    const first = deferred()
    const second = deferred()
    mockGravatarUrl.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result, rerender } = renderHook(({ email }) => useGravatarUrl(email), {
      initialProps: { email: "ada@example.com" },
    })

    rerender({ email: "grace@example.com" })
    await act(async () => second.resolve("https://avatar/grace"))
    await act(async () => first.resolve("https://avatar/ada"))

    expect(result.current).toBe("https://avatar/grace")
  })

  it("drops the previous avatar as soon as the email changes", async () => {
    mockGravatarUrl.mockResolvedValueOnce("https://avatar/ada").mockReturnValueOnce(deferred().promise)
    const { result, rerender } = renderHook(({ email }) => useGravatarUrl(email), {
      initialProps: { email: "ada@example.com" },
    })
    await waitFor(() => expect(result.current).toBe("https://avatar/ada"))

    rerender({ email: "grace@example.com" })

    expect(result.current).toBe("")
  })
})
