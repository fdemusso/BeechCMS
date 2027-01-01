// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { Extension } from "@tiptap/react"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import type { Slice } from "@tiptap/pm/model"
import { adoptSlice, prefersHtml } from "../image/image-nodes"

/** Images that arrive by paste or drop: files, and the ones inside the HTML of a page or a document. */
export const FileHandler = Extension.create({
  name: "fileHandler",
  // Before the handlers that act on the text of the same paste.
  priority: 1000,

  addProseMirrorPlugins() {
    const { editor } = this
    const { uploads } = editor.storage.image

    const insertTransfer = (data: DataTransfer | null, slice: Slice, pos?: number): boolean => {
      const files = Array.from(data?.files ?? [])
      const html = data?.getData("text/html") ?? ""
      if (files.length > 0 && !prefersHtml(html, slice, files, uploads)) {
        uploads.forgetProblems()
        editor.commands.insertImageFiles(files, pos)
        return true
      }
      // With nothing left to insert, the default would only delete the selected text.
      return uploads.reportProblems() && slice.size === 0
    }

    return [
      new Plugin({
        key: new PluginKey(this.name),
        props: {
          transformPasted: (slice) => adoptSlice(slice, uploads),
          handlePaste: (_view, event, slice) => insertTransfer(event.clipboardData, slice),
          handleDrop: (view, event, slice) => {
            if (view.dragging) return false
            const target = view.posAtCoords({ left: event.clientX, top: event.clientY })
            return insertTransfer(event.dataTransfer, slice, target?.pos)
          },
        },
      }),
    ]
  },
})
