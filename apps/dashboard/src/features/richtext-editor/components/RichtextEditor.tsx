// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { MinimalTiptapEditor } from "@/components/ui/minimal-tiptap"
import { useReportPendingValue } from "@/components/fields/hooks/use-pending-values"
import { uploadFile } from "@/lib/upload"
import { deleteSessionImage } from "../lib/session-images"
import type { Content } from "@tiptap/react"

interface RichtextEditorProps {
  value: unknown
  onChange: (value: unknown) => void
  placeholder?: string
}

export function RichtextEditor({ value, onChange, placeholder }: RichtextEditorProps) {
  const { t } = useTranslation()
  const sessionImages = useRef<string[]>([])
  const lastValue = useRef(value)
  const isClosed = useRef(false)
  const [isUploading, setIsUploading] = useState(false)
  useReportPendingValue(isUploading)

  // Keep track of the latest value to use it during cleanup
  useEffect(() => {
    lastValue.current = value
  }, [value])

  const handleUpload = useCallback(async (file: File) => {
    const url = await uploadFile(file)
    // Nothing can refer to a file that arrives after the editor has closed.
    if (isClosed.current) void deleteSessionImage(url)
    else sessionImages.current.push(url)
    return url
  }, [])

  // Session cleanup: delete images that were uploaded but not kept in the final text
  useEffect(() => {
    isClosed.current = false
    return () => {
      isClosed.current = true
      const finalContent = typeof lastValue.current === "string"
        ? lastValue.current
        : JSON.stringify(lastValue.current || "")

      // Images that were uploaded in this session but are NO LONGER in the content
      const finalUrls = new Set<string>(finalContent.match(/https?:\/\/[^\s"'\\]+/g) || [])
      const orphaned = sessionImages.current.filter((url) => !finalUrls.has(url))

      void Promise.allSettled(orphaned.map(deleteSessionImage))
    }
  }, [])

  return (
    <MinimalTiptapEditor
      value={value as Content}
      onChange={onChange}
      className="w-full min-h-[400px]"
      editorContentClassName="p-5 flex-1 flex flex-col"
      output="json"
      placeholder={placeholder || t("content.editor.placeholder", "Scrivi qui il tuo contenuto...")}
      autofocus={false}
      editable={true}
      editorClassName="focus:outline-none"
      uploader={handleUpload}
      onUploadingChange={setIsUploading}
    />
  )
}
