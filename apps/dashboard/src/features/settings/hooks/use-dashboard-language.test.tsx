// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"

const auth = vi.hoisted(() => ({ status: "authenticated" as "authenticated" | "unauthenticated" }))

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }))
vi.mock("../api/settings.api", () => ({ settingsApi: { updateLanguage: vi.fn() } }))

import { toast } from "sonner"
import i18n from "@/lib/i18n"
import { settingsApi } from "../api/settings.api"
import { useDashboardLanguage } from "./use-dashboard-language"

function renderLanguage() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook(() => useDashboardLanguage(), { wrapper })
}

beforeEach(() => {
  vi.clearAllMocks()
  auth.status = "authenticated"
  vi.mocked(settingsApi.updateLanguage).mockResolvedValue(undefined)
})

// changeLanguage is a spy on the real i18n instance, so it must be restored before the next test.
afterEach(async () => {
  vi.restoreAllMocks()
  await i18n.changeLanguage("en")
})

describe("useDashboardLanguage", () => {
  it("setLanguage switches i18next to the given language and shows the matching toast", () => {
    const changeLanguage = vi.spyOn(i18n, "changeLanguage").mockResolvedValue((() => "") as never)
    const { result } = renderLanguage()

    act(() => result.current.setLanguage("it"))

    expect(changeLanguage).toHaveBeenCalledWith("it")
    expect(toast.success).toHaveBeenCalledWith("Lingua cambiata in Italiano")
  })

  it("words the confirmation in the language just chosen, naming it in itself", () => {
    vi.spyOn(i18n, "changeLanguage").mockResolvedValue((() => "") as never)
    const { result } = renderLanguage()

    act(() => result.current.setLanguage("de"))

    expect(toast.success).toHaveBeenCalledWith("Sprache auf Deutsch umgestellt")
  })

  it("reports the resolved language, not the raw detected one", async () => {
    // A regional tag keeps `language` as typed while `resolvedLanguage` falls back to a supported one.
    await i18n.changeLanguage("it-IT")
    const { result } = renderLanguage()

    expect(result.current.language).toBe("it")
  })

  it("records the chosen language for the emails of a signed-in user", async () => {
    const { result } = renderLanguage()

    act(() => result.current.setLanguage("fr"))

    await waitFor(() => expect(settingsApi.updateLanguage).toHaveBeenCalledWith("fr"))
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("says so, in the chosen language, when the language of the emails was not saved", async () => {
    vi.mocked(settingsApi.updateLanguage).mockRejectedValue(new Error("network down"))
    const { result } = renderLanguage()

    act(() => result.current.setLanguage("it"))

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Impossibile salvare la lingua delle tue email. Sceglila di nuovo."))
  })

  it("records nothing when nobody is signed in", async () => {
    auth.status = "unauthenticated"
    const { result } = renderLanguage()

    await act(async () => result.current.setLanguage("it"))

    expect(toast.success).toHaveBeenCalled()
    expect(settingsApi.updateLanguage).not.toHaveBeenCalled()
  })
})
