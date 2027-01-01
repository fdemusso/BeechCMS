// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Pure types and utility functions shared across the minimal-tiptap module.
 *
 * It imports no component, hook or extension, so that any layer can use it without import cycles.
 */
import { getHTMLFromFragment, type Content, type Editor } from "@tiptap/react"
import { IS_MAC } from "@/lib/platform"
import { withoutTemporaryImages } from "./extensions/image/image-nodes"

/** Output format produced by the editor. Matches the `output` option in UseMinimalTiptapEditorProps. */
export type OutputFormat = "html" | "json" | "text" | "markdown"

type ShortcutKeyResult = {
  symbol: string
  readable: string
}

export const isClient = (): boolean => typeof window !== "undefined"
export const isServer = (): boolean => !isClient()
const isMacOS = (): boolean => IS_MAC

const shortcutKeyMap: Record<string, ShortcutKeyResult> = Object.assign(
  Object.create(null),
  {
    mod: isMacOS()
      ? { symbol: "⌘", readable: "Command" }
      : { symbol: "Ctrl", readable: "Control" },
    alt: isMacOS()
      ? { symbol: "⌥", readable: "Option" }
      : { symbol: "Alt", readable: "Alt" },
    shift: { symbol: "⇧", readable: "Shift" },
  }
)

export const getShortcutKey = (key: string): ShortcutKeyResult => {
  const lower = key.toLowerCase()
  return Object.hasOwn(shortcutKeyMap, lower)
    ? shortcutKeyMap[lower]
    : { symbol: key, readable: key }
}

export const getShortcutKeys = (keys: string[]): ShortcutKeyResult[] =>
  keys.map(getShortcutKey)

export const normalizeContent = (content: unknown): Content | undefined => {
  if (content === undefined || content === null || content === "") {
    return undefined
  }
  if (typeof content === "string") {
    const trimmed = content.trim()
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return JSON.parse(trimmed) as Content
      } catch {
        return content as Content
      }
    }
    return content as Content
  }
  return content as Content
}

export const getOutput = (
  editor: Editor,
  format: OutputFormat | undefined
): object | string => {
  const doc = withoutTemporaryImages(editor.state.doc)
  switch (format) {
    case "json":
      return doc.toJSON()
    case "html":
      return editor.isEmpty ? "" : getHTMLFromFragment(doc.content, editor.schema)
    case "markdown":
      return editor.isEmpty ? "" : (editor.markdown?.serialize(doc.toJSON()) ?? "")
    default:
      return editor.getText()
  }
}

export const isUrl = (
  text: string,
  options: { requireHostname: boolean } = {
    requireHostname: false,
  }
): boolean => {
  if (text.includes("\n")) return false

  try {
    const url = new URL(text)
    const blockedProtocols = [
      "javascript:",
      "file:",
      "vbscript:",
      "data:",
    ]

    if (blockedProtocols.includes(url.protocol)) return false
    if (url.hostname) return true

    return (
      url.protocol !== "" &&
      (url.pathname.startsWith("//") || url.pathname.startsWith("http")) &&
      !options.requireHostname
    )
  } catch {
    return false
  }
}

export const sanitizeUrl = (url: string | null | undefined): string | undefined => {
  if (!url) return undefined

  return isUrl(url) || /^(\/|#|mailto:|sms:|fax:|tel:)/.test(url) ? url : `https://${url}`
}

export const randomId = (): string => Math.random().toString(36).slice(2, 11)
