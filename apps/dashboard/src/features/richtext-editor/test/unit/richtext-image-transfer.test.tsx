// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Images that reach the rich text field by drag and drop or from the clipboard, in the real editor.
 * Only the upload call and the toasts are mocked. What the server accepts is covered in `packages/core`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import type { Editor, JSONContent } from "@tiptap/react"
import { closeHistory } from "@tiptap/pm/history"
import { toast } from "sonner"
import { PendingValuesContext } from "@/components/fields/hooks/use-pending-values"
import { TooltipProvider } from "@/components/ui/tooltip"

const mocked = vi.hoisted(() => ({ uploadFile: vi.fn(), deleteUpload: vi.fn() }))

vi.mock("@/lib/upload", () => mocked)
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

import { RichtextEditor } from "../../components/RichtextEditor"

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
const png = (name: string, size = 8) => new File([new Uint8Array(size)], name, { type: "image/png" })
const stored = (name: string) => `https://cms.test/api/media/${name}`

interface Transfer { files?: File[]; html?: string; text?: string }

function transferData({ files = [], html = "", text = "" }: Transfer) {
  const data: Record<string, string> = { "text/html": html, "text/plain": text, Text: text }
  return { files, types: [], getData: (type: string) => data[type] ?? "" }
}

describe("RichtextEditor images", () => {
  let value: JSONContent
  const pending = vi.fn()

  function Field() {
    const [content, setContent] = useState<unknown>(value)
    return (
      <PendingValuesContext value={pending}>
        <TooltipProvider>
          <RichtextEditor value={content} onChange={(next) => { value = next as JSONContent; setContent(next) }} />
        </TooltipProvider>
      </PendingValuesContext>
    )
  }

  const surface = () => document.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }
  const editor = () => surface().editor

  async function openEditor(content: JSONContent[] = [{ type: "paragraph", content: [{ type: "text", text: "Before" }] }]) {
    value = { type: "doc", content }
    const view = render(<Field />)
    await waitFor(() => expect(editor().isEmpty).toBe(false))
    act(() => { editor().commands.setTextSelection(editor().state.doc.content.size) })
    return view
  }

  function paste(transfer: Transfer) {
    const event = new Event("paste", { bubbles: true, cancelable: true })
    Object.assign(event, { clipboardData: transferData(transfer) })
    act(() => { surface().dispatchEvent(event) })
  }

  function drop(transfer: Transfer, pos: number) {
    // The DOM of the tests has no layout, so ProseMirror cannot find the position under the pointer.
    vi.spyOn(editor().view, "posAtCoords").mockReturnValue({ pos, inside: -1, affinity: 1 })
    // happy-dom sends `selectionchange` synchronously, so a focused ProseMirror would answer itself forever.
    vi.spyOn(editor().view, "focus").mockReturnValue(undefined)
    const event = new Event("drop", { bubbles: true, cancelable: true })
    Object.assign(event, { dataTransfer: transferData(transfer), clientX: 1, clientY: 1 })
    act(() => { surface().dispatchEvent(event) })
  }

  const nodesOf = (node: JSONContent): JSONContent[] => [node, ...(node.content ?? []).flatMap(nodesOf)]
  const images = () => nodesOf(value).filter(({ type }) => type === "image").map(({ attrs }) => attrs?.src as string)
  const texts = () => nodesOf(value).flatMap(({ text }) => text ?? []).join("|")
  const pendingReports = () => pending.mock.calls.reduce((sum, [change]) => sum + (change as number), 0)

  beforeEach(() => {
    vi.clearAllMocks()
    mocked.uploadFile.mockImplementation(async (file: File) => stored(file.name))
    mocked.deleteUpload.mockResolvedValue(undefined)
  })

  afterEach(() => vi.restoreAllMocks())

  it("a pasted image is uploaded, and the value holds its stored address", async () => {
    await openEditor()

    paste({ files: [png("shot.png")] })

    await waitFor(() => expect(images()).toEqual([stored("shot.png")]))
    expect(texts()).toBe("Before")
  })

  it("images pasted one after the other are all kept", async () => {
    await openEditor()

    paste({ files: [png("first.png")] })
    paste({ files: [png("second.png")] })

    await waitFor(() => expect(images()).toEqual(["first.png", "second.png"].map(stored)))
    act(() => { editor().commands.insertContent("After") })
    expect(images()).toHaveLength(2)
    expect(texts()).toBe("Before|After")
  })

  it("an embedded image given as a link in the toolbar is uploaded", async () => {
    await openEditor()

    act(() => { editor().commands.setImages([{ src: `data:image/png;base64,${PIXEL}`, alt: "Pixel" }]) })

    await waitFor(() => expect(images()).toEqual([stored("image.png")]))
  })

  it("images dropped together are uploaded and keep their order", async () => {
    await openEditor()

    drop({ files: [png("a.png"), png("b.png"), png("c.png"), png("d.png")] }, 0)

    await waitFor(() => expect(images()).toEqual(["a.png", "b.png", "c.png", "d.png"].map(stored)))
    expect(texts()).toBe("Before")
  })

  it("text copied with a picture of itself keeps the text and adds no image", async () => {
    await openEditor()

    // Spreadsheets and word processors add a bitmap of the selection next to its HTML.
    paste({ html: "<p>Total <b>42</b></p>", files: [png("rendering.png")] })

    await waitFor(() => expect(texts()).toContain("42"))
    expect(images()).toEqual([])
    expect(mocked.uploadFile).not.toHaveBeenCalled()
  })

  it("an image copied from a page is uploaded once, from its file", async () => {
    await openEditor()

    paste({ html: `<img src="data:image/png;base64,${PIXEL}">`, files: [png("copied.png")] })

    await waitFor(() => expect(images()).toEqual([stored("copied.png")]))
    expect(mocked.uploadFile).toHaveBeenCalledTimes(1)
  })

  it.each(["paste", "drop"] as const)("a %s of a page uploads its embedded images and links the others", async (how) => {
    await openEditor()
    const html = `<p>Intro</p><img src="data:image/png;base64,${PIXEL}"><p>Middle</p><img src="https://other.test/cat.png"><p>End</p>`

    if (how === "paste") paste({ html })
    else drop({ html }, 0)

    await waitFor(() => expect(images()).toEqual([stored("image.png"), "https://other.test/cat.png"]))
    expect(texts()).toMatch(/Intro.*Middle.*End/)
  })

  it("a page with images only the source app can read keeps its text and reports them once", async () => {
    await openEditor()

    paste({ html: '<p>Report</p><img src="file:///C:/Temp/clip_image001.png"><img src="blob:https://other.test/1"><p>End</p>' })

    await waitFor(() => expect(texts()).toMatch(/Report.*End/))
    expect(images()).toEqual([])
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it("refuses the files an image field refuses, and still adds the valid one", async () => {
    await openEditor()

    drop({
      files: [
        new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" }),
        png("huge.png", 5 * 1024 * 1024 + 1),
        png("empty.png", 0),
        png("ok.png"),
      ],
    }, 0)

    await waitFor(() => expect(images()).toEqual([stored("ok.png")]))
    const [, options] = vi.mocked(toast.error).mock.calls[0]
    for (const name of ["logo.svg", "huge.png", "empty.png"]) expect(options?.description).toContain(name)
    expect(mocked.uploadFile).toHaveBeenCalledTimes(1)
  })

  it("drops the scripts and event handlers of a pasted page", async () => {
    await openEditor()

    paste({ html: '<p onclick="x()">Safe</p><script>alert(1)</script><img src="https://other.test/a.png" onerror="x()"><a href="javascript:x()">link</a>' })

    await waitFor(() => expect(texts()).toContain("Safe"))
    expect(JSON.stringify(value)).not.toMatch(/onerror|onclick|alert|javascript:/)
  })

  it("an image keeps the size of its file, not the one it is drawn at while it loads", async () => {
    await openEditor()
    paste({ files: [png("shot.png")] })
    await waitFor(() => expect(images()).toEqual([stored("shot.png")]))
    const image = document.querySelector<HTMLImageElement>(".ProseMirror img")!
    vi.spyOn(image, "width", "get").mockReturnValue(120)
    vi.spyOn(image, "naturalWidth", "get").mockReturnValue(480)
    vi.spyOn(image, "naturalHeight", "get").mockReturnValue(220)

    fireEvent.load(image)

    await waitFor(() => {
      const node = nodesOf(value).find(({ type }) => type === "image")
      expect(node?.attrs).toMatchObject({ width: 480, height: 220 })
    })
  })

  describe("while an image is uploading", () => {
    let finish: (url: string) => void
    let fail: (error: Error) => void

    beforeEach(() => {
      mocked.uploadFile.mockImplementation(() => new Promise<string>((resolve, reject) => { finish = resolve; fail = reject }))
    })

    async function pasteSlowImage() {
      paste({ files: [png("slow.png")] })
      await waitFor(() => expect(mocked.uploadFile).toHaveBeenCalledTimes(1))
    }

    it("the value never holds the temporary address, and the form is told to wait", async () => {
      await openEditor()

      await pasteSlowImage()

      expect(pendingReports()).toBe(1)
      expect(JSON.stringify(value)).not.toContain("blob:")
      await act(async () => finish(stored("slow.png")))
      expect(images()).toEqual([stored("slow.png")])
      expect(pendingReports()).toBe(0)
    })

    it("a failed upload stays in the text with a retry, and out of the value", async () => {
      const user = userEvent.setup()
      await openEditor()
      await pasteSlowImage()
      await act(async () => fail(new Error("Not allowed")))
      expect(images()).toEqual([])
      expect(pendingReports()).toBe(0)
      expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("slow.png"), { description: "Not allowed" })

      await user.click(await screen.findByRole("button", { name: "Retry" }))

      await waitFor(() => expect(mocked.uploadFile).toHaveBeenCalledTimes(2))
      await act(async () => finish(stored("slow.png")))
      expect(images()).toEqual([stored("slow.png")])
    })

    it("an image removed during its upload comes back stored when the removal is undone", async () => {
      await openEditor()
      await pasteSlowImage()
      // The history joins changes made within half a second: the removal has to be a step of its own.
      act(() => { editor().view.dispatch(closeHistory(editor().state.tr)) })
      act(() => { editor().commands.clearContent(true) })
      await waitFor(() => expect(pendingReports()).toBe(0))
      await act(async () => finish(stored("slow.png")))

      act(() => { editor().commands.undo() })

      await waitFor(() => expect(images()).toEqual([stored("slow.png")]))
    })

    it("closing the editor deletes the file that arrives afterwards", async () => {
      const { unmount } = await openEditor()
      await pasteSlowImage()
      unmount()

      await act(async () => finish(stored("late.png")))

      expect(mocked.deleteUpload).toHaveBeenCalledWith("late.png")
    })
  })

  it("a stored temporary address leaves the value at the next edit", async () => {
    await openEditor([
      { type: "paragraph", content: [{ type: "text", text: "Before" }] },
      { type: "image", attrs: { src: "blob:https://cms.test/gone" } },
    ])
    await waitFor(() => expect(document.querySelector("img")).not.toBeNull())
    fireEvent.error(document.querySelector("img")!)

    act(() => { editor().commands.insertContentAt(1, "x") })

    await waitFor(() => expect(texts()).toBe("xBefore"))
    expect(images()).toEqual([])
  })

  it("a 200 KB one-line paste goes in without blocking the tab", async () => {
    await openEditor()
    const line = '{"a":[1,2],"b":[3]},'.repeat(10_000)
    const start = performance.now()

    paste({ text: line })

    // Well above a linear paste and below the seconds a quadratic check takes.
    expect(performance.now() - start).toBeLessThan(1500)
    expect(editor().getText()).toContain(line)
  })
})
