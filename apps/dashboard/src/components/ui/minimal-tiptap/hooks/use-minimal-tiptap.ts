// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import type { Editor } from "@tiptap/react"
import type { Content, UseEditorOptions } from "@tiptap/react"
import { StarterKit } from "@tiptap/starter-kit"
import { useEditor, useEditorState } from "@tiptap/react"
import i18n from "i18next"
import { IMAGE_MIME_TYPES, resolveFileOptions } from "@beechcms/core"
import { Typography } from "@tiptap/extension-typography"
import { TextStyle } from "@tiptap/extension-text-style"
import { Placeholder, Selection } from "@tiptap/extensions"
import { Markdown } from "@tiptap/markdown"
import { TaskItem, TaskList } from "@tiptap/extension-list"
import { TableKit } from "@tiptap/extension-table"
import { Image } from "../extensions/image/image"
import { HorizontalRule } from "../extensions/horizontal-rule/horizontal-rule"
import { CodeBlockLowlight } from "../extensions/code-block-lowlight/code-block-lowlight"
import { Color } from "../extensions/color/color"
import { UnsetAllMarks } from "../extensions/unset-all-marks/unset-all-marks"
import { ResetMarksOnEnter } from "../extensions/reset-marks-on-enter/reset-marks-on-enter"
import { FileHandler } from "../extensions/file-handler"
import { MarkdownPaste } from "../extensions/markdown-paste/markdown-paste"
import { cn } from "@/lib/utils"
import { hasPendingUploads } from "../extensions/image/image-nodes"
import { describeImageProblems } from "../extensions/image/image-problems"
import { getOutput, normalizeContent } from "../shared"
import { useThrottle } from "../hooks/use-throttle"
import { toast } from "sonner"

export interface UseMinimalTiptapEditorProps extends UseEditorOptions {
  value?: Content
  output?: "html" | "json" | "text" | "markdown"
  placeholder?: string
  editorClassName?: string
  throttleDelay?: number
  onUpdate?: (content: Content) => void
  onBlur?: (content: Content) => void
  uploader?: (file: File) => Promise<string>
  /** True while an image of the document is uploading. The value leaves it out until it is stored. */
  onUploadingChange?: (isUploading: boolean) => void
}

// The limits of an image field that sets none.
const { maxSize: MAX_IMAGE_SIZE } = resolveFileOptions({ id: "", alias: "", label: "", type: "file", fileOptions: { accept: "image" } })

const createExtensions = ({
  placeholder,
  uploader,
  output = "json",
}: {
  placeholder: string
  uploader?: (file: File) => Promise<string>
  output: UseMinimalTiptapEditorProps["output"]
}) => [
  StarterKit.configure({
    blockquote: { HTMLAttributes: { class: "block-node" } },
    // bold
    bulletList: { HTMLAttributes: { class: "list-node" } },
    code: { HTMLAttributes: { class: "inline", spellcheck: "false" } },
    codeBlock: false,
    // document
    dropcursor: { width: 2, class: "ProseMirror-dropcursor border" },
    // gapcursor
    // hardBreak
    heading: { HTMLAttributes: { class: "heading-node" } },
    // undoRedo
    horizontalRule: false,
    // italic
    // listItem
    // listKeymap
    link: {
      enableClickSelection: true,
      openOnClick: false,
      HTMLAttributes: {
        class: "link",
      },
    },
    orderedList: { HTMLAttributes: { class: "list-node" } },
    paragraph: { HTMLAttributes: { class: "text-node" } },
    // strike
    // text
    // underline
    // trailingNode
  }),
  
  Image.configure({
    allowedMimeTypes: IMAGE_MIME_TYPES,
    maxFileSize: MAX_IMAGE_SIZE,
    // Parsed so that a paste can upload it: see `adoptImages`.
    allowBase64: true,
    uploadFn: (file) => uploader ? uploader(file) : Promise.reject(new Error("No uploader")),
    onProblems(problems) {
      toast.error(i18n.t("editor.imagesNotAdded", { count: problems.length }), {
        description: describeImageProblems(problems, i18n.t, MAX_IMAGE_SIZE),
        className: "whitespace-pre-line",
      })
    },
    onUploadError(file, error) {
      toast.error(i18n.t("editor.imageUploadFailed", { name: file.name }), {
        description: error instanceof Error ? error.message : undefined,
      })
    },
    onActionSuccess({ action }) {
      const mapping: Record<string, string> = Object.assign(Object.create(null), {
        copyImage: "Copy Image",
        copyLink: "Copy Link",
        download: "Download",
      })
      const actionName = Object.hasOwn(mapping, action) ? mapping[action] : action
      toast.success(actionName, {
        position: "bottom-right",
        description: "Image action success",
      })
    },
    onActionError(error, { action }) {
      const mapping: Record<string, string> = Object.assign(Object.create(null), {
        copyImage: "Copy Image",
        copyLink: "Copy Link",
        download: "Download",
      })
      const actionName = Object.hasOwn(mapping, action) ? mapping[action] : action
      toast.error(`Failed to ${actionName}`, {
        position: "bottom-right",
        description: error.message,
      })
    },
  }),
  FileHandler,
  Color,
  TextStyle,
  Selection,
  Typography,
  UnsetAllMarks,
  HorizontalRule,
  ResetMarksOnEnter,
  CodeBlockLowlight,
  Placeholder.configure({ placeholder: () => placeholder }),
  // Add MarkdownPaste extension when output is markdown
  ...(output === "markdown" ? [
    // Markdown with GFM support for tables, task lists, etc.
    Markdown.configure({
      markedOptions: {
        gfm: true,
      },
    }),
    // Task lists (checkboxes)
    TaskList.configure({
      HTMLAttributes: { class: "task-list-node" },
    }),
    TaskItem.configure({
      nested: true,
    }),
    // Tables
    TableKit.configure({
      table: {
        resizable: true,
        HTMLAttributes: { class: "table-node" },
      },
    }),
    MarkdownPaste
  ] : []),
]

export const useMinimalTiptapEditor = ({
  value,
  output = "json",
  placeholder = "",
  editorClassName,
  throttleDelay = 0,
  onUpdate,
  onBlur,
  uploader,
  onUploadingChange,
  ...props
}: UseMinimalTiptapEditorProps) => {
  const throttledSetValue = useThrottle(
    (value: Content) => onUpdate?.(value),
    throttleDelay
  )

  const handleUpdate = React.useCallback(
    (editor: Editor) => throttledSetValue(getOutput(editor, output)),
    [output, throttledSetValue]
  )

  const handleCreate = React.useCallback(
    (editor: Editor) => {
      const normalized = normalizeContent(value)
      if (normalized && editor.isEmpty) {
        // Hydrating from `value` is not an edit: Tiptap 3 emits `update` from setContent by default, and that
        // marked every form with a rich text field as having unsaved changes the moment it opened.
        editor.commands.setContent(normalized, {
          contentType: output === "markdown" ? "markdown" : undefined,
          emitUpdate: false,
        })
      }
    },
    [value, output]
  )

  const handleBlur = React.useCallback(
    (editor: Editor) => onBlur?.(getOutput(editor, output)),
    [output, onBlur]
  )

  const editor = useEditor({
    immediatelyRender: false,
    extensions: createExtensions({ placeholder, uploader, output }),
    editorProps: {
      attributes: {
        autocomplete: "off",
        autocorrect: "off",
        autocapitalize: "off",
        class: cn("focus:outline-hidden", editorClassName),
      },
    },
    onUpdate: ({ editor }) => handleUpdate(editor),
    onCreate: ({ editor }) => handleCreate(editor),
    onBlur: ({ editor }) => handleBlur(editor),
    ...props,
  })

  React.useEffect(() => {
    if (!editor || editor.isDestroyed) return
    if (value === undefined || value === null) return

    const normalized = normalizeContent(value)
    if (!normalized) return

    const currentOutput = getOutput(editor, output)
    if (output === "json") {
      const currentJson = JSON.stringify(currentOutput)
      const newJson = JSON.stringify(normalized)
      if (currentJson !== newJson) {
        editor.commands.setContent(normalized, { emitUpdate: false })
      }
    } else {
      if (currentOutput !== normalized) {
        editor.commands.setContent(normalized, {
          contentType: output === "markdown" ? "markdown" : undefined,
          emitUpdate: false,
        })
      }
    }
  }, [editor, value, output])

  const isUploading = useEditorState({
    editor,
    selector: ({ editor }) => editor !== null && hasPendingUploads(editor.state.doc, editor.storage.image.uploads),
  }) ?? false

  React.useEffect(() => {
    onUploadingChange?.(isUploading)
  }, [isUploading, onUploadingChange])

  return editor
}

export default useMinimalTiptapEditor
