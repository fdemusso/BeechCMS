// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Cross-slice: entry-editor + fields + shared. The real `useSchema` chain runs and only the HTTP client and chrome
 * are mocked, to prove the dialog's template mode end to end through the real form.
 */

import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, waitFor, fireEvent } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createElement, type ReactNode } from "react"
import type { Seed } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"

const mockNavigate = vi.fn()
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useBlocker: () => ({ state: "unblocked", reset: vi.fn(), proceed: vi.fn() }),
}))
const mocked = vi.hoisted(() => ({ settings: vi.fn(), schema: vi.fn() }))
vi.mock("@/lib/rpc", () => ({
  rpc: { api: { settings: { $get: mocked.settings }, schema: { $get: mocked.schema } } },
}))
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: "u1" }, status: "authenticated" }) }))
vi.mock("@/features/shared/hooks/use-permissions", () => ({
  usePermissions: () => ({ can: () => true, canAnywhere: () => true, canGlobally: () => true, effective: {} }),
}))
vi.mock("@/features/backrefs", () => ({ ReferencedByPanel: () => null }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

import { EntryEditorDialog, type EntryDialogTemplateMode, type TemplateModeSubmitResult } from "@/features/entry-editor"

const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
// The canonical posts seed has no date, confidential, restricted or boolean field, so the suite adds one of each.
// Its richtext, file and relation fields need providers and endpoints this harness leaves out, so only its scalars stay.
const SEED: Seed = {
  ...posts,
  branches: [
    ...posts.branches.filter((branch) => branch.type === "text" || branch.type === "number"),
    { id: "br_12", alias: "publish_on", label: "Publish on", type: "date" },
    { id: "br_13", alias: "tax_code", label: "Tax code", type: "text", policies: { classification: "confidential" } },
    { id: "br_14", alias: "pin", label: "Pin", type: "text", policies: { classification: "restricted" } },
    { id: "br_15", alias: "featured", label: "Featured", type: "boolean" },
  ],
}

function renderEditor(overrides: Partial<EntryDialogTemplateMode> = {}) {
  const onSubmit = vi.fn<EntryDialogTemplateMode["onSubmit"]>(async () => ({ ok: true }))
  const onClose = vi.fn()
  const templateMode: EntryDialogTemplateMode = {
    name: "Weekly digest",
    values: { title: "Digest" },
    isExisting: false,
    showsConfidential: true,
    onSubmit,
    ...overrides,
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(EntryEditorDialog, {
        schemaSlug: "posts",
        entryId: undefined,
        isDraftContext: false,
        open: true,
        onClose,
        templateMode: overrides.onSubmit ? { ...templateMode, onSubmit: overrides.onSubmit } : templateMode,
      })
    )
  )
  return { onSubmit: overrides.onSubmit ?? onSubmit, onClose }
}

async function nameInput() {
  return screen.findByLabelText("Template name")
}

describe("EntryEditorDialog — template mode", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocked.schema.mockResolvedValue({ json: async () => [SEED] })
    mocked.settings.mockResolvedValue({
      json: async () => ({ locales: ["en"], defaultLocale: "en", defaultLanguage: "en" }),
    })
  })

  it("opens with the template's name and values, titled New Post template, without required marker, delete or layout control", async () => {
    renderEditor()

    expect(await nameInput()).toHaveValue("Weekly digest")
    await waitFor(() => expect(screen.getByLabelText(/^Title/)).toHaveValue("Digest"))
    expect(screen.getByText("New Post template")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Save template" })).toBeInTheDocument()
    expect(screen.getByText("Title").closest("label")?.querySelector("svg")).toBeNull()
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Edit Layout" })).not.toBeInTheDocument()
  })

  it("hides the restricted field always, and the confidential field when showsConfidential is false", async () => {
    renderEditor({ showsConfidential: false })
    await nameInput()

    expect(screen.getByLabelText(/^Contact Email/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^Pin/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/^Tax code/)).not.toBeInTheDocument()
  })

  it("shows the confidential field, and still no restricted one, when showsConfidential is true", async () => {
    renderEditor({ showsConfidential: true })
    await nameInput()

    expect(screen.getByLabelText(/^Tax code/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/^Pin/)).not.toBeInTheDocument()
  })

  it("saving sends the trimmed name and only the fields the template opened with or the user edited, then closes", async () => {
    const { onSubmit, onClose } = renderEditor()
    fireEvent.change(await nameInput(), { target: { value: "  Weekly newsletter  " } })
    await waitFor(() => expect(screen.getByLabelText(/^Title/)).toHaveValue("Digest"))
    fireEvent.change(screen.getByLabelText(/^Contact Email/), { target: { value: "team@example.com" } })

    fireEvent.click(screen.getByRole("button", { name: "Save template" }))

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    // The untouched boolean and blank fields would otherwise ride along as false and "".
    expect(onSubmit).toHaveBeenCalledWith({
      name: "Weekly newsletter",
      values: { title: "Digest", contact_email: "team@example.com" },
    })
  })

  it("clearing a field the template opened with removes it from the saved values", async () => {
    const { onSubmit } = renderEditor({ values: { title: "Digest", contact_email: "team@example.com" } })
    await waitFor(() => expect(screen.getByLabelText(/^Contact Email/)).toHaveValue("team@example.com"))
    fireEvent.change(screen.getByLabelText(/^Contact Email/), { target: { value: "" } })

    fireEvent.click(screen.getByRole("button", { name: "Save template" }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({ name: "Weekly digest", values: { title: "Digest" } })
  })

  it("a blank name shows Give the template a name on the name field and does not call onSubmit", async () => {
    const { onSubmit, onClose } = renderEditor({ name: "" })
    await nameInput()

    fireEvent.click(screen.getByRole("button", { name: "Save template" }))

    expect(await screen.findByText("Give the template a name")).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it("a nameError result shows under the name field and keeps the dialog open", async () => {
    const onSubmit = vi.fn(async (): Promise<TemplateModeSubmitResult> => ({ ok: false, nameError: "Name already taken" }))
    const { onClose } = renderEditor({ onSubmit })
    await nameInput()

    fireEvent.click(screen.getByRole("button", { name: "Save template" }))

    expect(await screen.findByText("Name already taken")).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it("a fieldErrors result shows its message on the matching field", async () => {
    const onSubmit = vi.fn(
      async (): Promise<TemplateModeSubmitResult> => ({
        ok: false,
        fieldErrors: [{ field: "publish_on", message: "Unknown date expression" }],
      })
    )
    renderEditor({ onSubmit })
    await nameInput()

    fireEvent.click(screen.getByRole("button", { name: "Save template" }))

    expect(await screen.findByText("Unknown date expression")).toBeInTheDocument()
  })

  it("a date field shows a stored {{today+7}} as written and saves an expression typed into it unchanged", async () => {
    const { onSubmit } = renderEditor({ values: { publish_on: "{{today+7}}" } })
    const dateInput = await screen.findByPlaceholderText("A date, or {{today+7}}")
    await waitFor(() => expect(dateInput).toHaveValue("{{today+7}}"))
    fireEvent.focus(dateInput)
    fireEvent.change(dateInput, { target: { value: "{{today+30}}" } })
    fireEvent.blur(dateInput)

    fireEvent.click(screen.getByRole("button", { name: "Save template" }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({ name: "Weekly digest", values: { publish_on: "{{today+30}}" } })
  })
})
