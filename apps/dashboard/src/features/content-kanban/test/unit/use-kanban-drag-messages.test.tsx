// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core"
import type { ReactNode } from "react"
import i18n from "i18next"
import { toast } from "sonner"
import type { Branch } from "@beechcms/core"
import { moveKanbanCard } from "@/lib/content-api"
import { ApiError } from "@/lib/http/api-error"
import { useKanbanDrag } from "../../utils/use-kanban-drag"

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }))
vi.mock("@/lib/content-api", () => ({ moveKanbanCard: vi.fn() }))

const axis: Branch = { id: "br_11", alias: "priority", label: "Priority", type: "tags", multiple: false, options: [{ value: "low", color: "#64748b" }] }

describe("useKanbanDrag — messages of a failed move", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("de")
  })
  afterAll(async () => {
    await i18n.changeLanguage("en")
  })

  it.each([
    [404, "Dieser Eintrag ist nicht mehr verfügbar."],
    [500, "Die Karte konnte nicht verschoben werden. Versuchen Sie es erneut."],
  ])("a %d answer is reported in the dashboard language", async (status, message) => {
    vi.mocked(moveKanbanCard).mockRejectedValue(new ApiError(status, null))
    const client = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(
      () => useKanbanDrag({ seedSlug: "articles", axisBranchId: axis.id, axisBranch: axis, canEdit: true, activeSort: false, activeFilters: [], search: "", sort: null as never, dispatch: vi.fn() }),
      { wrapper }
    )
    act(() => result.current.onDragStart({ active: { id: "e1", data: { current: { colValue: "low" } } } } as unknown as DragStartEvent))

    await act(() => result.current.onDragEnd({ over: { id: "column", data: { current: { colValue: null } } } } as unknown as DragEndEvent) as unknown as Promise<void>)

    expect(toast.error).toHaveBeenLastCalledWith(message)
  })
})
