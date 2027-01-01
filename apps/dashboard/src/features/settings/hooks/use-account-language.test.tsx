// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, renderHook, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ME_QUERY_KEY, type MeResponse } from "@/features/shared"

vi.mock("../api/settings.api", () => ({ settingsApi: { updateLanguage: vi.fn() } }))

import i18n from "@/lib/i18n"
import { settingsApi } from "../api/settings.api"
import { useRecordAccountLanguage } from "./use-account-language"

/** Renders the hook for an account whose profile is already loaded with `language`. */
function renderRecorder(language: MeResponse["language"]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(ME_QUERY_KEY, { id: "u1", language } as MeResponse)
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  renderHook(() => useRecordAccountLanguage(), { wrapper })
  return client
}

describe("useRecordAccountLanguage", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.mocked(settingsApi.updateLanguage).mockResolvedValue(undefined)
    await i18n.changeLanguage("es")
  })

  afterEach(async () => {
    await i18n.changeLanguage("en")
  })

  it("records the language on screen once for an account that has none", async () => {
    const client = renderRecorder(null)

    await waitFor(() => expect(client.getQueryData<MeResponse>(ME_QUERY_KEY)?.language).toBe("es"))

    expect(vi.mocked(settingsApi.updateLanguage).mock.calls).toEqual([["es"]])
  })

  it("never replaces a language already recorded", async () => {
    renderRecorder("de")

    await act(async () => {})

    expect(settingsApi.updateLanguage).not.toHaveBeenCalled()
  })

  it("does not keep retrying after a failure", async () => {
    vi.mocked(settingsApi.updateLanguage).mockRejectedValue(new Error("network down"))

    renderRecorder(null)
    await act(async () => {})

    expect(settingsApi.updateLanguage).toHaveBeenCalledTimes(1)
  })
})
