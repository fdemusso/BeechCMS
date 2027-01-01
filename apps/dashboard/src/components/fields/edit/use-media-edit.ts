// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { extensionFromUrl, isExtensionAccepted, isMimeAccepted, resolveFileOptions } from "@beechcms/core"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { uploadFile } from "@/lib/upload"
import { appendUniqueUrl, isAssetListBranch, isValidMediaUrl, moveItem, parseAssetListValue } from "../asset-urls"
import { useReportPendingValue } from "../hooks/use-pending-values"
import type { FieldEditProps } from "../types"
import { canRenderImageUrl } from "./can-render-image-url"

/** What a `file` field holds and the ways to change it: a link, an upload, files picked from the library. */
export function useMediaEdit({ branch, value, onChange }: Pick<FieldEditProps, "branch" | "value" | "onChange">) {
  const { t } = useTranslation()
  const { accept, maxSize } = resolveFileOptions(branch)
  const isMultiple = isAssetListBranch(branch)
  const url = typeof value === "string" ? value : ""
  const [isDragging, setIsDragging] = React.useState(false)
  const [isUploading, setIsUploading] = React.useState(false)
  const [isValidatingUrl, setIsValidatingUrl] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [urlInput, setUrlInput] = React.useState(isMultiple ? "" : url)

  const assets = React.useMemo(() => (isMultiple ? parseAssetListValue(value) : []), [isMultiple, value])

  const isBusy = isUploading || isValidatingUrl
  useReportPendingValue(isBusy)

  const [prevUrl, setPrevUrl] = React.useState(url)
  const [prevIsMultiple, setPrevIsMultiple] = React.useState(isMultiple)
  if (url !== prevUrl || isMultiple !== prevIsMultiple) {
    setPrevUrl(url)
    setPrevIsMultiple(isMultiple)
    setUrlInput(isMultiple ? "" : url)
    setError(null)
    setIsDragging(false)
  }

  function addUrl(next: string) {
    if (!isMultiple) {
      onChange(next)
      return
    }
    onChange(appendUniqueUrl(parseAssetListValue(value), next))
    setUrlInput("")
  }

  async function upload(file: File) {
    if (!isMimeAccepted(file.type, accept)) {
      setError(t(accept === "image" ? "media.errorNotImage" : "media.errorNotAccepted"))
      return
    }
    if (file.size > maxSize) {
      setError(t("media.errorTooLarge"))
      return
    }
    setError(null)
    setIsUploading(true)
    try {
      addUrl(await uploadFile(file))
    } catch (err) {
      const message = err instanceof Error ? err.message : "Error during upload"
      setError(message)
      toast.error(message)
    } finally {
      setIsUploading(false)
    }
  }

  /** Takes the typed link: an image has to load, any other file is checked by extension, like the server does. */
  async function applyUrlInput() {
    const candidate = urlInput.trim()
    if (!candidate) {
      if (isMultiple) return
      setError(null)
      onChange("")
      return
    }
    if (!isMultiple && candidate === url) return

    if (!isValidMediaUrl(candidate)) {
      setError(t("media.errorHttps"))
      return
    }

    if (accept !== "image") {
      const absolute = new URL(candidate, window.location.origin).href
      if (!isExtensionAccepted(extensionFromUrl(absolute), accept)) {
        setError(t("media.errorNotAccepted"))
        return
      }
      setError(null)
      addUrl(candidate)
      return
    }

    setError(null)
    setIsValidatingUrl(true)
    try {
      if (await canRenderImageUrl(candidate)) addUrl(candidate)
      else setError(t("media.errorNotRenderable"))
    } catch {
      setError(t("media.errorNotRenderable"))
    } finally {
      setIsValidatingUrl(false)
    }
  }

  function addPicked(urls: readonly string[]) {
    setError(null)
    if (isMultiple) {
      onChange(urls.reduce(appendUniqueUrl, parseAssetListValue(value)))
      setUrlInput("")
    } else if (urls[0] !== undefined) {
      onChange(urls[0])
    }
  }

  return {
    accept,
    maxSize,
    isMultiple,
    url,
    assets,
    urlInput,
    setUrlInput,
    error,
    isBusy,
    isDragging,
    setIsDragging,
    upload,
    applyUrlInput,
    addPicked,
    clear: () => onChange(""),
    removeAt: (index: number) => onChange(assets.filter((_, position) => position !== index)),
    moveAsset: (from: number, to: number) => onChange(moveItem(assets, from, to)),
  }
}
