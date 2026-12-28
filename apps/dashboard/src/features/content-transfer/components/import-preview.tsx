// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import * as React from "react"
import { useTranslation } from "react-i18next"
import type { Seed, TransferFormat } from "@beechcms/core"

import { PREVIEW_BYTES, previewImport, type ImportPreviewData } from "../lib/import-preview"

export interface ImportPreviewProps {
  file: File
  format: TransferFormat
  seed: Seed
}

/** The first rows of the chosen file, read in the browser before anything is uploaded. */
export function ImportPreview({ file, format, seed }: ImportPreviewProps) {
  const { t } = useTranslation()
  const [preview, setPreview] = React.useState<ImportPreviewData | null>(null)

  React.useEffect(() => {
    let isStale = false
    file
      .slice(0, PREVIEW_BYTES)
      .text()
      .then((text) => {
        if (!isStale) setPreview(previewImport(text, format, seed, file.size <= PREVIEW_BYTES))
      })
      // An unreadable file has no preview; the upload reports its own failure.
      .catch(() => {
        if (!isStale) setPreview(null)
      })
    return () => {
      isStale = true
    }
  }, [file, format, seed])

  if (!preview) return null

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{t("transfer.import.preview.title")}</p>
      {preview.rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("transfer.import.preview.empty")}</p>
      ) : (
        <div className="max-h-48 overflow-auto rounded-control border border-border">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-muted text-left">
                {preview.columns.map((column) => (
                  <th key={column} className="px-2 py-1.5 font-medium">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((cells, rowIndex) => (
                <tr key={rowIndex} className="border-b border-border last:border-0">
                  {preview.columns.map((column, cellIndex) => (
                    <td key={column} className="max-w-40 truncate px-2 py-1.5">
                      {cells[cellIndex] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {preview.ignored.length > 0 && (
        <p className="text-xs text-status-danger-foreground">
          {t("transfer.import.preview.ignored", { columns: preview.ignored.join(", ") })}
        </p>
      )}
      {preview.refused !== null && (
        <p className="text-xs text-status-danger-foreground">
          {t("transfer.import.preview.refused", { field: preview.refused })}
        </p>
      )}
      {preview.invalidRows > 0 && (
        <p className="text-xs text-status-danger-foreground">
          {t("transfer.import.preview.invalidRows", { count: preview.invalidRows })}
        </p>
      )}
    </div>
  )
}
