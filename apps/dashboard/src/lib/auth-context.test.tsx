// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"

const mocked = vi.hoisted(() => ({ refreshToken: vi.fn(), setAccessToken: vi.fn(), clearAccessToken: vi.fn(), setup: vi.fn(), bindUser: vi.fn() }))
vi.mock("./api", async (importOriginal) => ({
  decodeJwtPayload: (await importOriginal<typeof import("./api")>()).decodeJwtPayload,
  refreshToken: mocked.refreshToken,
  setAccessToken: mocked.setAccessToken,
  clearAccessToken: mocked.clearAccessToken,
}))
vi.mock("./rpc", () => ({ rpc: { auth: { setup: { $get: mocked.setup } } } }))
vi.mock("./query-cache-persistence", () => ({ queryCachePersistence: { bindUser: mocked.bindUser, clear: vi.fn() } }))

import { act, renderHook, waitFor } from "@testing-library/react"
import { AuthProvider } from "@/components/auth-provider"
import { useAuth, useOptionalAuth } from "./auth-context"

function tokenFor(payload: object): string {
  return `header.${btoa(JSON.stringify(payload))}.signature`
}

const setupAnswer = (needsSetup: boolean) => ({ json: async () => ({ needsSetup }) })

describe("AuthProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.refreshToken.mockResolvedValue(tokenFor({ email: "ada@example.com", name: "Ada", surname: "Lovelace" }))
    mocked.setup.mockResolvedValue(setupAnswer(false))
  })

  async function signedIn() {
    const hook = renderHook(() => useAuth(), { wrapper: AuthProvider })
    await waitFor(() => expect(hook.result.current.status).toBe("authenticated"))
    return hook
  }

  it("starts loading, with no user and an unknown setup state", async () => {
    mocked.refreshToken.mockReturnValue(new Promise(() => {}))
    mocked.setup.mockReturnValue(new Promise(() => {}))

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider })

    expect(result.current).toMatchObject({ status: "loading", user: null, needsSetup: null })
  })

  it("signs in the user of the refreshed token and keeps the cached data for them only", async () => {
    const { result } = await signedIn()

    expect(result.current.user).toEqual({ email: "ada@example.com", name: "Ada", surname: "Lovelace" })
    expect(mocked.setAccessToken).toHaveBeenCalledWith(tokenFor({ email: "ada@example.com", name: "Ada", surname: "Lovelace" }))
    expect(mocked.bindUser).toHaveBeenCalledWith("ada@example.com")
  })

  it("is unauthenticated, with the token cleared, when the refresh fails", async () => {
    mocked.refreshToken.mockRejectedValue(new Error("401"))

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider })

    await waitFor(() => expect(result.current.status).toBe("unauthenticated"))
    expect(result.current.user).toBeNull()
    expect(mocked.clearAccessToken).toHaveBeenCalledOnce()
  })

  it("names a user without a name Admin", async () => {
    mocked.refreshToken.mockResolvedValue(tokenFor({ email: "root@example.com" }))

    const { result } = await signedIn()

    expect(result.current.user).toEqual({ email: "root@example.com", name: "Admin", surname: undefined })
  })

  it("signs in without a user, and binds no cached data, when the token cannot be read", async () => {
    mocked.refreshToken.mockResolvedValue("not-a-jwt")

    const { result } = await signedIn()

    expect(result.current.user).toBeNull()
    expect(mocked.bindUser).not.toHaveBeenCalled()
  })

  it("clearToken signs the user out", async () => {
    const { result } = await signedIn()

    act(() => result.current.clearToken())

    expect(result.current).toMatchObject({ status: "unauthenticated", user: null })
    expect(mocked.clearAccessToken).toHaveBeenCalledOnce()
  })

  it("checks the setup state again when the window gets focus", async () => {
    const { result } = await signedIn()
    await waitFor(() => expect(result.current.needsSetup).toBe(false))
    mocked.setup.mockResolvedValue(setupAnswer(true))

    act(() => { window.dispatchEvent(new Event("focus")) })

    await waitFor(() => expect(result.current.needsSetup).toBe(true))
  })

  it("keeps the last known setup state when a check fails", async () => {
    const { result } = await signedIn()
    await waitFor(() => expect(result.current.needsSetup).toBe(false))
    mocked.setup.mockRejectedValue(new Error("offline"))

    await act(async () => result.current.recheckSetup())

    expect(result.current.needsSetup).toBe(false)
  })

  it("polls the setup state every 30 seconds and stops when it unmounts", async () => {
    const setInterval = vi.spyOn(window, "setInterval")
    const clearInterval = vi.spyOn(window, "clearInterval")
    const { unmount } = await signedIn()
    const poll = setInterval.mock.calls.findIndex(([, delay]) => delay === 30_000)
    const checksBefore = mocked.setup.mock.calls.length

    unmount()
    window.dispatchEvent(new Event("focus"))

    expect(poll).toBeGreaterThanOrEqual(0)
    expect(clearInterval).toHaveBeenCalledWith(setInterval.mock.results[poll].value)
    expect(mocked.setup).toHaveBeenCalledTimes(checksBefore)
    setInterval.mockRestore()
    clearInterval.mockRestore()
  })
})

describe("useAuth", () => {
  it("throws outside AuthProvider", () => {
    const renderOutside = () => renderHook(() => useAuth())

    expect(renderOutside).toThrow("useAuth must be used inside AuthProvider")
  })
})

describe("useOptionalAuth", () => {
  it("returns null outside AuthProvider", () => {
    const { result } = renderHook(() => useOptionalAuth())

    expect(result.current).toBeNull()
  })
})
