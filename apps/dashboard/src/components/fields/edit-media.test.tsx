// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi, beforeEach, afterAll } from "vitest"
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react"
import type { ReactElement } from "react"
import { MAX_ASSET_LIST_ITEMS } from "@beechcms/core"
import { MediaEdit } from "@/components/fields/edit/media"
import { FieldsProvider, type FieldsContextType } from "@/components/fields/context"
import type { MediaPickerProps } from "@/components/fields/types"
import { TooltipProvider } from "@/components/ui/tooltip"
import { uploadFile } from "@/lib/upload"

vi.mock("@/lib/upload", () => ({
  uploadFile: vi.fn(),
}))

const pickerProps = vi.fn<(props: MediaPickerProps) => void>()

/** Stands in for the library picker: records what the field asks of it. */
function StubMediaPicker(props: MediaPickerProps) {
  pickerProps(props)
  return <div data-testid="media-picker" />
}

/** Renders a field inside the fields context, with the picker stubbed and media browsing switchable. */
function renderField(ui: ReactElement, { canBrowseMedia = false }: { canBrowseMedia?: boolean } = {}) {
  const fieldsConfig = {
    useCanBrowseMedia: () => canBrowseMedia,
    components: { MediaPicker: StubMediaPicker },
  } as unknown as FieldsContextType
  return render(
    <TooltipProvider>
      <FieldsProvider value={fieldsConfig}>{ui}</FieldsProvider>
    </TooltipProvider>
  )
}

const lastPickerProps = () => pickerProps.mock.lastCall![0]

const mockBranch = {
  id: "br_01",
  alias: "cover",
  label: "Cover",
  type: "file" as const,
  fileOptions: { accept: "image" as const },
}

const mockDocumentBranch = {
  id: "br_03",
  alias: "brief",
  label: "Brief",
  type: "file" as const,
  fileOptions: { accept: "document" as const, maxSize: 1000 },
}

const mockAssetListBranch = {
  id: "br_02",
  alias: "images",
  label: "Images",
  type: "file" as const,
  multiple: true,
  format: "asset-list" as const,
}

describe("MediaEdit", () => {
  const onChange = vi.fn()
  const originalImage = globalThis.Image

  class MockImage {
    onload: ((this: HTMLImageElement, ev: Event) => unknown) | null = null
    onerror: ((this: HTMLImageElement, ev: Event | string) => unknown) | null =
      null

    set src(value: string) {
      setTimeout(() => {
        if (value.includes("valid-image")) {
          this.onload?.call(this as unknown as HTMLImageElement, new Event("load"))
          return
        }
        this.onerror?.call(this as unknown as HTMLImageElement, new Event("error"))
      }, 0)
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal("Image", MockImage)
  })

  afterAll(() => {
    globalThis.Image = originalImage
  })

  it("value vuoto -> mostra input di testo e pulsante di upload", () => {
    renderField(<MediaEdit branch={mockBranch} value="" onChange={onChange} />)
    expect(screen.getByRole("textbox")).toBeInTheDocument()
    expect(screen.getByRole("button")).toBeInTheDocument()
  })

  it("value con URL -> mostra anteprima e textbox con URL", () => {
    renderField(
      <MediaEdit
        branch={mockBranch}
        value="https://example.com/photo.jpg"
        onChange={onChange}
      />
    )
    expect(screen.getByRole("img")).toBeInTheDocument()
    expect(screen.getByRole("textbox")).toHaveValue("https://example.com/photo.jpg")
  })

  it("Rimozione -> chiama onChange('')", () => {
    renderField(
      <MediaEdit
        branch={mockBranch}
        value="https://example.com/photo.jpg"
        onChange={onChange}
      />
    )
    fireEvent.click(screen.getByRole("button", { name: /Remove image/i }))
    expect(onChange).toHaveBeenCalledWith("")
  })

  it("Mostra input URL con placeholder", () => {
    renderField(<MediaEdit branch={mockBranch} value="" onChange={onChange} />)
    expect(screen.getByPlaceholderText(/Image link/i)).toBeInTheDocument()
  })

  it("URL con schema non HTTP/HTTPS (es. ftp:, javascript:) -> mostra errore e non salva", async () => {
    renderField(<MediaEdit branch={mockBranch} value="" onChange={onChange} />)
    const input = screen.getByRole("textbox")
    fireEvent.change(input, {
      target: { value: "ftp://example.com/image.jpg" },
    })
    fireEvent.blur(input)

    await waitFor(() => {
      expect(screen.getByText(/must start with https/i)).toBeInTheDocument()
    })
    expect(onChange).not.toHaveBeenCalled()
  })

  it("URL HTTP / localhost in sviluppo locale -> accetta e salva URL renderizzabile", async () => {
    renderField(<MediaEdit branch={mockBranch} value="" onChange={onChange} />)
    const input = screen.getByRole("textbox")
    const localUrl = "http://localhost:8789/api/media/valid-image.jpg"
    fireEvent.change(input, {
      target: { value: localUrl },
    })
    fireEvent.blur(input)

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith(localUrl)
    })
  })

  it("URL renderizzabile -> chiama onChange con link esterno", async () => {
    renderField(<MediaEdit branch={mockBranch} value="" onChange={onChange} />)
    const input = screen.getByRole("textbox")
    const validUrl = "https://cdn.example.com/valid-image?id=123"
    fireEvent.change(input, {
      target: { value: validUrl },
    })
    fireEvent.blur(input)

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith(validUrl)
    })
  })

  it("URL non renderizzabile -> mostra errore e blocca salvataggio", async () => {
    renderField(<MediaEdit branch={mockBranch} value="" onChange={onChange} />)
    const input = screen.getByRole("textbox")
    fireEvent.change(input, {
      target: { value: "https://example.com/not-image" },
    })
    fireEvent.blur(input)

    await waitFor(() => {
      expect(screen.getByText(/not renderable as image/i)).toBeInTheDocument()
    })
    expect(onChange).not.toHaveBeenCalled()
  })

  it("Upload: disabilita input durante uploading e su successo chiama onChange con url", async () => {
    vi.mocked(uploadFile).mockResolvedValue("/api/media/abc123.jpg")

    renderField(<MediaEdit branch={mockBranch} value="" onChange={onChange} />)

    const input = document.querySelector('input[type="file"]')
    expect(input).toBeInTheDocument()

    const file = new File(["x"], "test.png", { type: "image/png" })
    fireEvent.change(input!, { target: { files: [file] } })

    await waitFor(() => {
      expect(screen.getByRole("textbox")).toBeDisabled()
    })

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith("/api/media/abc123.jpg")
    })
  })

  it("Asset-list: aggiunge URL", async () => {
    renderField(
      <MediaEdit
        branch={mockAssetListBranch}
        value={["https://cdn.example.com/a.jpg"]}
        onChange={onChange}
      />
    )
    const input = screen.getByRole("textbox")
    const validUrl = "https://cdn.example.com/valid-image?id=999"
    fireEvent.change(input, {
      target: { value: validUrl },
    })
    fireEvent.blur(input)

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith([
        "https://cdn.example.com/a.jpg",
        validUrl,
      ])
    })
  })

  it("Asset-list: ignora chiavi prototype riservate (constructor, toString) e non causa inquinamento", () => {
    const invalidPrototypeObject = Object.create(null)
    invalidPrototypeObject.constructor = "https://cdn.example.com/valid-image.jpg"
    invalidPrototypeObject.toString = "http://localhost:8789/valid-image.jpg"

    renderField(
      <MediaEdit
        branch={mockAssetListBranch}
        value={[invalidPrototypeObject, { url: "http://localhost:8789/valid-image.jpg" }]}
        onChange={onChange}
      />
    )

    // Solo l'oggetto con proprietà propria 'url' deve essere parsato
    expect(screen.getByRole("img")).toHaveAttribute("src", "http://localhost:8789/valid-image.jpg")
  })

  it("shows Choose from library when useCanBrowseMedia is true", () => {
    renderField(<MediaEdit branch={mockBranch} value="" onChange={onChange} />, { canBrowseMedia: true })

    expect(screen.getByRole("button", { name: /Choose from library/i })).toBeInTheDocument()
  })

  it("hides Choose from library when useCanBrowseMedia is false", () => {
    renderField(<MediaEdit branch={mockBranch} value="" onChange={onChange} />, { canBrowseMedia: false })

    expect(screen.queryByRole("button", { name: /Choose from library/i })).not.toBeInTheDocument()
  })

  it("opens the picker with single selection, the field's accept and maxSize, and maxFiles 1", () => {
    renderField(<MediaEdit branch={mockDocumentBranch} value="" onChange={onChange} />, { canBrowseMedia: true })

    fireEvent.click(screen.getByRole("button", { name: /Choose from library/i }))

    expect(screen.getByTestId("media-picker")).toBeInTheDocument()
    expect(lastPickerProps()).toMatchObject({ open: true, selection: "single", accept: "document", maxSize: 1000, maxFiles: 1 })
  })

  it("opens the picker in list mode with maxFiles equal to the room left", () => {
    const current = ["https://cdn.example.com/a.jpg", "https://cdn.example.com/b.jpg"]
    renderField(<MediaEdit branch={mockAssetListBranch} value={current} onChange={onChange} />, { canBrowseMedia: true })

    fireEvent.click(screen.getByRole("button", { name: /Choose from library/i }))

    expect(lastPickerProps()).toMatchObject({ selection: "multiple", maxFiles: MAX_ASSET_LIST_ITEMS - current.length })
  })

  it("replaces a single value with the picked URL", () => {
    renderField(<MediaEdit branch={mockBranch} value="https://cdn.example.com/old.jpg" onChange={onChange} />, {
      canBrowseMedia: true,
    })
    fireEvent.click(screen.getByRole("button", { name: /Choose from library/i }))

    act(() => lastPickerProps().onPick(["/api/media/new.png"]))

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith("/api/media/new.png")
  })

  it("appends picked URLs to a list after the existing ones, dropping duplicates", () => {
    const current = ["https://cdn.example.com/a.jpg"]
    renderField(<MediaEdit branch={mockAssetListBranch} value={current} onChange={onChange} />, { canBrowseMedia: true })
    fireEvent.click(screen.getByRole("button", { name: /Choose from library/i }))

    act(() => lastPickerProps().onPick(["/api/media/b.png", "https://cdn.example.com/a.jpg", "/api/media/c.png"]))

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(["https://cdn.example.com/a.jpg", "/api/media/b.png", "/api/media/c.png"])
  })

  it("disables Choose from library when a list holds MAX_ASSET_LIST_ITEMS items", () => {
    const full = Array.from({ length: MAX_ASSET_LIST_ITEMS }, (_, index) => `https://cdn.example.com/${index}.jpg`)

    renderField(<MediaEdit branch={mockAssetListBranch} value={full} onChange={onChange} />, { canBrowseMedia: true })

    expect(screen.getByRole("button", { name: /Choose from library/i })).toBeDisabled()
  })

  it("previews a PDF value of a document field as a file chip with its name and no img", () => {
    renderField(<MediaEdit branch={mockDocumentBranch} value="https://cdn.example.com/files/brief.pdf" onChange={onChange} />)

    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "brief.pdf" })).toHaveAttribute("href", "https://cdn.example.com/files/brief.pdf")
    expect(screen.getByRole("button", { name: /Remove file/i })).toBeInTheDocument()
  })

  it("refuses an image upload on a document field with errorNotAccepted and never calls uploadFile", async () => {
    renderField(<MediaEdit branch={mockDocumentBranch} value="" onChange={onChange} />)
    const input = document.querySelector('input[type="file"]')!
    const image = new File(["x"], "photo.png", { type: "image/png" })

    fireEvent.change(input, { target: { files: [image] } })

    expect(await screen.findByText(/does not accept this type of file/i)).toBeInTheDocument()
    expect(uploadFile).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it("refuses an upload larger than maxSize with errorTooLarge", async () => {
    renderField(<MediaEdit branch={mockDocumentBranch} value="" onChange={onChange} />)
    const input = document.querySelector('input[type="file"]')!
    const oversized = new File(["x".repeat(1001)], "brief.pdf", { type: "application/pdf" })

    fireEvent.change(input, { target: { files: [oversized] } })

    expect(await screen.findByText(/larger than this field allows/i)).toBeInTheDocument()
    expect(uploadFile).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it("accepts a .pdf link on a document field without an image probe", async () => {
    renderField(<MediaEdit branch={mockDocumentBranch} value="" onChange={onChange} />)
    const input = screen.getByRole("textbox")
    const pdfUrl = "https://cdn.example.com/files/brief.pdf"
    fireEvent.change(input, { target: { value: pdfUrl } })

    fireEvent.blur(input)

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(pdfUrl))
  })

  it("refuses a .png link on a document field", async () => {
    renderField(<MediaEdit branch={mockDocumentBranch} value="" onChange={onChange} />)
    const input = screen.getByRole("textbox")
    fireEvent.change(input, { target: { value: "https://cdn.example.com/valid-image.png" } })

    fireEvent.blur(input)

    expect(await screen.findByText(/does not accept this type of file/i)).toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })
})
