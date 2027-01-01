// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from "vitest"
import type { ReactElement } from "react"
import { MemoryRouter } from "react-router-dom"
import { render as renderBare, screen, fireEvent, waitFor } from "@testing-library/react"

import { ApiError } from "@/lib/http/api-error"
import { ContentDeleteDialog } from "@/features/content-delete-dialog/content-delete-dialog"
import { BulkDeleteError } from "@/features/content-delete-dialog/relation-in-use"

vi.mock("@/features/shared/hooks/use-permissions", () => ({ usePermissions: () => ({ can: () => true, canAnywhere: () => true, effective: {} }) }))

const render = (ui: ReactElement) => renderBare(ui, { wrapper: MemoryRouter })

const seed = {
  slug: "items",
  label: "Item",
  labelPlural: "Items",
  branches: [],
} as any

describe("ContentDeleteDialog", () => {
  it("entry singola: mostra testo al singolare e id preview", async () => {
    render(
      <ContentDeleteDialog
        open
        onOpenChange={vi.fn()}
        seed={seed}
        mode="purge"
        entryIds={["id-1"]}
        onConfirm={vi.fn().mockResolvedValue(undefined)}
      />
    )

    expect(screen.getByText(/Delete this .*entry forever/i)).toBeInTheDocument()
    expect(screen.getByText(/ID: id-1/)).toBeInTheDocument()
  })

  it("entry multiple: testo al plurale e anteprima con ellissi quando >3", () => {
    render(
      <ContentDeleteDialog
        open
        onOpenChange={vi.fn()}
        seed={seed}
        mode="purge"
        entryIds={["id-1", "id-2", "id-3", "id-4"]}
        onConfirm={vi.fn().mockResolvedValue(undefined)}
      />
    )

    expect(screen.getByText(/Delete 4 .*entries forever/i)).toBeInTheDocument()
    expect(screen.getByText(/ID: id-1, id-2, id-3, …/)).toBeInTheDocument()
  })

  it("click Annulla chiude il dialog", () => {
    const onOpenChange = vi.fn()
    render(
      <ContentDeleteDialog
        open
        onOpenChange={onOpenChange}
        seed={seed}
        mode="purge"
        entryIds={["id-1"]}
        onConfirm={vi.fn().mockResolvedValue(undefined)}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /cancel/i }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("onConfirm successo: stato deleting e chiusura dialog", async () => {
    const onOpenChange = vi.fn()
    const onConfirm = vi.fn().mockResolvedValue(undefined)

    render(
      <ContentDeleteDialog
        open
        onOpenChange={onOpenChange}
        seed={seed}
        mode="purge"
        entryIds={["id-1"]}
        onConfirm={onConfirm}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /delete forever/i }))

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1)
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("onConfirm errore: mostra messaggio e non chiude", async () => {
    const onOpenChange = vi.fn()
    const onConfirm = vi.fn().mockRejectedValue(new Error("Custom delete error"))

    render(
      <ContentDeleteDialog
        open
        onOpenChange={onOpenChange}
        seed={seed}
        mode="purge"
        entryIds={["id-1"]}
        onConfirm={onConfirm}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /delete forever/i }))

    expect(await screen.findByText("Custom delete error")).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it("a trash-mode dialog offers a reversible move and no irreversibility warning", () => {
    render(
      <ContentDeleteDialog
        open
        onOpenChange={vi.fn()}
        seed={seed}
        entryIds={["id-1"]}
        mode="trash"
        onConfirm={vi.fn().mockResolvedValue(undefined)}
      />
    )

    expect(screen.getAllByText(/Move to Trash/i).length).toBeGreaterThan(0)
    expect(screen.queryByText(/cannot be undone/i)).not.toBeInTheDocument()
  })

  it("a purge-mode dialog states the deletion is permanent", () => {
    render(
      <ContentDeleteDialog
        open
        onOpenChange={vi.fn()}
        seed={seed}
        entryIds={["id-1"]}
        mode="purge"
        onConfirm={vi.fn().mockResolvedValue(undefined)}
      />
    )

    expect(screen.getByText(/cannot be undone/i)).toBeInTheDocument()
  })

  it("a purge refused with relation-in-use shows which relations still point to the entry", async () => {
    const refused = new ApiError(409, {
      type: "https://beechcms.dev/problems/relation-in-use",
      errors: [{ field: "ticket.customer", received: "2 referencing entries", references: { active: 1, trashed: 1 } }],
    })
    render(
      <ContentDeleteDialog
        open
        onOpenChange={vi.fn()}
        seed={seed}
        mode="purge"
        entryIds={["id-1"]}
        onConfirm={vi.fn().mockRejectedValue(refused)}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /delete forever/i }))

    expect(await screen.findByText(/ticket\.customer \(2\)/)).toBeInTheDocument()
    expect(screen.queryByText(/status code 409/)).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: /show entries/i })).toHaveAttribute("href", "/content/ticket?references=customer%3Aid-1")
    expect(screen.getByRole("link", { name: /open the trash/i })).toHaveAttribute("href", "/content/ticket/trash")
  })

  it("a bulk move to the Trash refused with relation-in-use keeps the count and adds the reason", async () => {
    const problem = { type: "relation-in-use", errors: [{ field: "ticket.customer", references: { active: 2, trashed: 0 } }] }
    render(
      <ContentDeleteDialog
        open
        onOpenChange={vi.fn()}
        seed={seed}
        entryIds={["id-1", "id-2"]}
        onConfirm={vi.fn().mockRejectedValue(new BulkDeleteError("1 of 2 stayed.", [problem]))}
      />
    )

    fireEvent.click(screen.getByRole("button", { name: /move to trash/i }))

    expect(await screen.findByText(/1 of 2 stayed\. .*ticket\.customer \(2\).*move them to the Trash first/)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /show entries/i })).toHaveAttribute("href", "/content/ticket")
  })
})
