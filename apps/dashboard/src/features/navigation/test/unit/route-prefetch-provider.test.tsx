// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"
import { RoutePrefetchProvider } from "../../index"
import { usePrefetchRoute } from "../../lib/route-prefetch"

describe("RoutePrefetchProvider", () => {
  it("hands its prefetch to the navigation links below it", () => {
    const prefetch = vi.fn()

    const { result } = renderHook(() => usePrefetchRoute(), {
      wrapper: ({ children }) => <RoutePrefetchProvider prefetch={prefetch}>{children}</RoutePrefetchProvider>,
    })

    expect(result.current).toBe(prefetch)
  })
})
