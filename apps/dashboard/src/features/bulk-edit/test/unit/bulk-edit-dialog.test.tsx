// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Bulk edit wizard, with the real dialog and the real field editors: what an editor emits is what this dialog has to
 * turn into a request, and a stubbed editor hid that JSON left as text. Only the request, the upload and the file
 * download are replaced. That the API accepts the request is covered by
 * apps/api/src/features/content/test/integration/content-bulk-validation.integration.test.ts.
 */

import { useState, type ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { EditorView } from "codemirror"
import type { Branch, Seed } from "@beechcms/core"

const { mutateAsync } = vi.hoisted(() => ({ mutateAsync: vi.fn() }))

vi.mock("@/features/content-management", () => ({ useBulkUpdate: () => ({ mutateAsync, isPending: false }) }))
vi.mock("@/lib/download-csv", () => ({ downloadCsv: vi.fn() }))
vi.mock("@/lib/upload", () => ({ uploadFile: vi.fn() }))

import { FieldsProvider, type FieldsContextType } from "@/components/fields/context"
import { TooltipProvider } from "@/components/ui/tooltip"
import { BulkEditDialog } from "@/features/bulk-edit/bulk-edit-dialog"
import { downloadCsv } from "@/lib/download-csv"
import { ApiError } from "@/lib/http/api-error"
import { uploadFile } from "@/lib/upload"

const seed: Seed = {
  slug: "posts",
  label: "Post",
  labelPlural: "Posts",
  displayNameAlias: "title",
  allowDrafts: false,
  branches: [
    { id: "br_01", alias: "title", label: "Title", type: "text" },
    { id: "br_02", alias: "subtitle", label: "Subtitle", type: "text" },
    { id: "br_03", alias: "related", label: "Related", type: "relation", multiple: true, targetSeed: "posts" },
    { id: "br_04", alias: "meta", label: "Meta", type: "json" },
    { id: "br_05", alias: "seo", label: "SEO", type: "group", fields: [{ id: "br_51", alias: "extra", label: "Extra", type: "json" }] },
    { id: "br_06", alias: "featured", label: "Featured", type: "boolean" },
    { id: "br_07", alias: "score", label: "Score", type: "number", numberOptions: { control: "slider", min: 10, max: 20 } },
    { id: "br_08", alias: "brief", label: "Brief", type: "file", fileOptions: { accept: "document" } },
    { id: "br_09", alias: "keywords", label: "Keywords", type: "tags" },
    { id: "br_10", alias: "badge", label: "Badge", type: "group", fields: [{ id: "br_61", alias: "visible", label: "Visible", type: "boolean" }] },
    { id: "br_11", alias: "hidden_field", label: "Hidden", type: "text", policies: { visibility: "hidden" } },
    { id: "br_12", alias: "secret_field", label: "Secret", type: "text", policies: { privacy: "encrypt" } },
    { id: "br_13", alias: "localized_field", label: "Localized", type: "text", localized: true },
    { id: "br_14", alias: "cover", label: "Cover", type: "group", fields: [{ id: "br_71", alias: "alt", label: "Alt", type: "text", localized: true }] },
  ] as Branch[],
}

const RELATED_ID = "7a1b3c5d-2e4f-4a6b-8c9d-0e1f2a3b4c5d"
const relatedEntry = { id: RELATED_ID, slug: null, data: { title: "Related post" } }

const fieldsConfig = {
  useSchema: () => ({ data: [seed], isLoading: false }),
  useLocaleConfig: () => undefined,
  useCanBrowseMedia: () => false,
  fetchById: async () => relatedEntry,
  searchRelations: async () => [relatedEntry],
  queryKeys: { detail: (slug: string, id: string) => [slug, id], lists: () => ["lists"] },
  components: { EntryEditorDialog: () => null, RichtextEditor: () => null, MediaPicker: () => null },
} as unknown as FieldsContextType

describe("BulkEditDialog", () => {
  const onOpenChange = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mutateAsync.mockReset()
    vi.mocked(uploadFile).mockReset()
  })

  function Providers({ children }: { children: ReactNode }) {
    const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
    return (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <FieldsProvider value={fieldsConfig}>{children}</FieldsProvider>
        </TooltipProvider>
      </QueryClientProvider>
    )
  }

  /** The dialog as a list page mounts it: always rendered, `open` driven from outside. */
  function Host({ selectedIds, initiallyOpen }: { selectedIds: string[]; initiallyOpen: boolean }) {
    const [open, setOpen] = useState(initiallyOpen)
    return (
      <>
        <button onClick={() => setOpen(true)}>reopen</button>
        <BulkEditDialog
          open={open}
          onOpenChange={(next) => {
            onOpenChange(next)
            setOpen(next)
          }}
          seed={seed}
          selectedIds={selectedIds}
          entryLabels={{ id1: "Item 1", id2: "Item 2" }}
        />
      </>
    )
  }

  const renderDialog = ({ selectedIds = ["id1", "id2"], initiallyOpen = true } = {}) =>
    render(<Host selectedIds={selectedIds} initiallyOpen={initiallyOpen} />, { wrapper: Providers })

  const button = (name: string | RegExp) => screen.getByRole("button", { name })
  const click = (name: string | RegExp) => fireEvent.click(button(name))
  const openPicker = () => fireEvent.keyDown(screen.getByRole("combobox", { name: "Field" }), { key: "ArrowDown" })

  function pickField(label: string) {
    openPicker()
    fireEvent.keyDown(screen.getByRole("option", { name: label }), { key: "Enter" })
  }

  const typeText = (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } })
  const review = () => click("Next")
  const apply = () => click(/^Update \d+ entr/)

  /** jsdom has no contenteditable input, so the text goes through CodeMirror's own transaction, as typing does. */
  async function typeJson(text: string) {
    const editor = EditorView.findFromDOM(await screen.findByTestId("json-code-editor"))!
    act(() => editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: text } }))
  }

  function chooseFile() {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    fireEvent.change(input, { target: { files: [new File(["x"], "brief.pdf", { type: "application/pdf" })] } })
  }

  async function pickRelated() {
    // The field picker hands focus back a tick after it closes; a popover opened before that would close on it.
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Field" })).toHaveFocus())
    click("Add…")
    fireEvent.click(await screen.findByRole("option", { name: /Related post/ }))
  }

  const sentFields = () => mutateAsync.mock.lastCall![0].fields as Record<string, unknown>

  function applyTitle() {
    pickField("Title")
    typeText("New Title")
    review()
    apply()
  }

  describe("choosing a field", () => {
    it("is not rendered while closed", () => {
      renderDialog({ initiallyOpen: false })

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })

    it("offers only the fields the API accepts in a bulk edit", () => {
      renderDialog()

      openPicker()

      expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
        "Title", "Subtitle", "Related", "Meta", "SEO", "Featured", "Score", "Brief", "Keywords", "Badge",
      ])
    })

    it("keeps Next disabled until a field is chosen", () => {
      renderDialog()

      expect(button("Next")).toBeDisabled()
    })

    it("drops the value typed for the previous field", () => {
      renderDialog()
      pickField("Title")
      typeText("Belongs to title")

      pickField("Subtitle")

      expect(screen.getByRole("textbox")).toHaveValue("")
    })
  })

  describe("confirming", () => {
    it("states the new value and the entry names before writing", () => {
      renderDialog()
      pickField("Title")
      typeText("New Title")

      review()

      expect(screen.getByText("New Title")).toBeInTheDocument()
      expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Item 1", "Item 2"])
      expect(mutateAsync).not.toHaveBeenCalled()
    })

    it("warns that an empty value clears the field", () => {
      renderDialog()
      pickField("Title")

      review()

      expect(screen.getByText(/This empties “Title”/)).toBeInTheDocument()
    })

    it("keeps the value when going back to the form", () => {
      renderDialog()
      pickField("Title")
      typeText("New Title")
      review()

      click("Back")

      expect(screen.getByRole("textbox")).toHaveValue("New Title")
    })

    it("names five entries, falling back to the id, and counts the rest", () => {
      renderDialog({ selectedIds: ["id1", "id2", "id3", "id4", "id5", "id6", "id7"] })
      pickField("Title")

      review()

      expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
        "Item 1", "Item 2", "id3", "id4", "id5", "…and 2 more",
      ])
    })
  })

  describe("json values", () => {
    beforeEach(() => mutateAsync.mockResolvedValue({ updated: 2, failed: [] }))

    it("sends the parsed object of a json field, not the text of the editor", async () => {
      renderDialog()
      pickField("Meta")
      await typeJson('{"a":1}')
      review()

      apply()

      await screen.findByText("2 entries updated")
      expect(mutateAsync).toHaveBeenCalledWith({ ids: ["id1", "id2"], fields: { meta: { a: 1 } } })
    })

    it("sends the parsed object of a json sub-field", async () => {
      renderDialog()
      pickField("SEO")
      await typeJson('{"a":1}')
      review()

      apply()

      await screen.findByText("2 entries updated")
      expect(sentFields()).toEqual({ seo: { extra: { a: 1 } } })
    })

    it("sends null for a json field whose text was deleted", async () => {
      renderDialog()
      pickField("Meta")
      await typeJson("{}")
      await typeJson("")
      review()

      apply()

      await screen.findByText("2 entries updated")
      expect(sentFields()).toEqual({ meta: null })
    })

    it.each(["Meta", "SEO", "Keywords"])("keeps Next disabled and says why while the text of %s is not valid", async (field) => {
      renderDialog()
      pickField(field)

      await typeJson('{"a":')

      expect(button("Next")).toBeDisabled()
      expect(screen.getByRole("alert")).toHaveTextContent(`Field "${field}" must contain valid JSON`)
    })
  })

  describe("controls that already show a value", () => {
    beforeEach(() => mutateAsync.mockResolvedValue({ updated: 2, failed: [] }))

    it.each([
      ["an unchecked box", "Featured", { featured: false }],
      ["a slider at its minimum", "Score", { score: 10 }],
      ["an unchecked box in a group", "Badge", { badge: { visible: false } }],
    ])("writes %s as shown when it is left untouched", async (_label, field, expected) => {
      renderDialog()
      pickField(field)
      review()

      apply()

      await screen.findByText("2 entries updated")
      expect(sentFields()).toEqual(expected)
    })

    it("does not say that an untouched checkbox clears the field", () => {
      renderDialog()
      pickField("Featured")

      review()

      expect(screen.getByText("No")).toBeInTheDocument()
      expect(screen.queryByText(/This empties/)).not.toBeInTheDocument()
    })
  })

  describe("uploads", () => {
    /** Keeps the next upload running until the returned function gives its URL. */
    function holdUpload(): (url: string) => void {
      let finish: (url: string) => void = () => {}
      vi.mocked(uploadFile).mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
      return (url) => finish(url)
    }

    it("keeps Next disabled until the upload ends, then sends its URL", async () => {
      const finishUpload = holdUpload()
      mutateAsync.mockResolvedValueOnce({ updated: 2, failed: [] })
      renderDialog()
      pickField("Brief")
      chooseFile()
      await waitFor(() => expect(button("Next")).toBeDisabled())
      await act(async () => finishUpload("https://cdn.example.com/brief.pdf"))
      review()

      apply()

      await screen.findByText("2 entries updated")
      expect(sentFields()).toEqual({ brief: "https://cdn.example.com/brief.pdf" })
    })

    it("ignores an upload that ends after another field was chosen", async () => {
      const finishUpload = holdUpload()
      renderDialog()
      pickField("Brief")
      chooseFile()
      await waitFor(() => expect(button("Next")).toBeDisabled())
      pickField("Title")

      await act(async () => finishUpload("https://cdn.example.com/brief.pdf"))

      expect(screen.getByRole("textbox")).toHaveValue("")
      expect(button("Next")).toBeEnabled()
    })
  })

  describe("relations", () => {
    it.each(["Add", "Remove"])("%s with nothing picked cannot be reviewed", (mode) => {
      renderDialog()
      pickField("Related")

      click(mode)

      expect(button("Next")).toBeDisabled()
    })

    it("Replace with nothing picked can be reviewed and warns that it clears the field", () => {
      renderDialog()
      pickField("Related")

      review()

      expect(screen.getByText(/This empties “Related”/)).toBeInTheDocument()
    })

    it.each(["Replace", "Add", "Remove"])("sends the picked ids with the %s mode", async (mode) => {
      mutateAsync.mockResolvedValueOnce({ updated: 2, failed: [] })
      renderDialog()
      pickField("Related")
      click(mode)
      await pickRelated()
      review()

      apply()

      await screen.findByText("2 entries updated")
      expect(sentFields()).toEqual({ related: { mode: mode.toLowerCase(), value: [RELATED_ID] } })
    })

    it("choosing the field again starts over in replace mode with nothing picked", async () => {
      renderDialog()
      pickField("Related")
      click("Add")
      await pickRelated()
      pickField("Title")

      pickField("Related")

      expect(button("Replace")).toHaveAttribute("aria-pressed", "true")
      expect(screen.queryByText("Related post")).not.toBeInTheDocument()
    })
  })

  describe("result", () => {
    it("names the failed entry and exports id, type and detail in the report", async () => {
      mutateAsync.mockResolvedValueOnce({
        updated: 1,
        failed: [{ id: "id2", problem: { status: 422, type: "content-not-found", detail: "not-found" } }],
      })
      renderDialog()
      applyTitle()
      await screen.findByText("Item 2: not-found")

      click("Download failure report")

      expect(downloadCsv).toHaveBeenCalledWith("bulk-edit-failures-posts.csv", [
        ["id", "type", "detail"],
        ["id2", "content-not-found", "not-found"],
      ])
    })

    it("shows the field errors of a refused request and goes back to the form with the value kept", async () => {
      mutateAsync.mockRejectedValueOnce(new ApiError(400, {
        type: "https://beechcms.dev/problems/content-validation-failed",
        detail: "Validation failed",
        errors: [{ field: "title", message: "Field 'title' is too long" }],
      }))
      renderDialog()
      applyTitle()
      expect(await screen.findByRole("alert")).toHaveTextContent("No entry was updated.Field 'title' is too long")

      click("Back")

      expect(screen.getByRole("textbox")).toHaveValue("New Title")
    })

    it.each([
      ["the detail of a refusal without field errors", { detail: "Dangerous markup" }, "Dangerous markup"],
      ["a generic reason when the refusal gives none", null, "Request failed"],
    ])("shows %s", async (_label, body, reason) => {
      mutateAsync.mockRejectedValueOnce(new ApiError(422, body))
      renderDialog()

      applyTitle()

      expect(await screen.findByRole("alert")).toHaveTextContent(`No entry was updated.${reason}`)
    })

    // Neither proves that nothing was written: the server may have stopped, or gone on, after some of the entries.
    it.each([
      ["a timeout", new DOMException("signal timed out", "TimeoutError")],
      ["a server error", new ApiError(500, null)],
    ])("says the outcome is unknown after %s, and does not count failures", async (_label, error) => {
      mutateAsync.mockRejectedValueOnce(error)
      renderDialog()

      applyTitle()

      expect(await screen.findByRole("alert")).toHaveTextContent(/did not confirm the update/)
      expect(screen.queryByText(/failed/)).not.toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument()
    })
  })

  describe("closing", () => {
    it("shows progress and cannot be dismissed while the request runs", () => {
      mutateAsync.mockReturnValueOnce(new Promise(() => {}))
      renderDialog()
      applyTitle()

      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })

      expect(screen.getByText("Updating…")).toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument()
      expect(onOpenChange).not.toHaveBeenCalled()
    })

    it("Cancel closes the dialog without writing", () => {
      renderDialog()

      click("Cancel")

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      expect(mutateAsync).not.toHaveBeenCalled()
    })

    it("reopening after an unfinished edit starts from an empty form", () => {
      renderDialog()
      pickField("Title")
      typeText("Abandoned")
      review()
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })

      click("reopen")

      expect(button("Next")).toBeDisabled()
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
    })

    it("reopening after a result shows the form again, not the old result", async () => {
      mutateAsync.mockResolvedValueOnce({ updated: 2, failed: [] })
      renderDialog()
      applyTitle()
      await screen.findByText("2 entries updated")
      fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0])

      click("reopen")

      expect(button("Next")).toBeDisabled()
      expect(screen.queryByText("2 entries updated")).not.toBeInTheDocument()
    })
  })
})
