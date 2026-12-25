// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { CsvRowReader, LineReader, parseNdjsonLine } from "@beechcms/core"
import type { Seed, TransferFormat } from "@beechcms/core"

export const PREVIEW_ROWS = 5
/** Enough for the first rows of any sensible file, without reading a large one into memory. */
export const PREVIEW_BYTES = 64 * 1024

export interface ImportPreviewData {
  columns: string[]
  /** One list of cells per row, aligned with `columns`. */
  rows: string[][]
  /** Columns the import drops: not a field of the seed, nor `slug`/`status`. */
  ignored: string[]
  /** NDJSON lines among the previewed ones that are not a JSON object. */
  invalidRows: number
}

/**
 * Parses the head of an import file with the readers the import worker uses.
 * `isWhole` is false when `text` is a truncated head, whose last record may be cut in half.
 */
export function previewImport(text: string, format: TransferFormat, seed: Seed, isWhole: boolean): ImportPreviewData {
  let columns: string[] = []
  let rows: string[][] = []
  let invalidRows = 0

  if (format === "csv") {
    const reader = new CsvRowReader()
    const [header = [], ...body] = [...reader.push(text), ...(isWhole ? reader.end() : [])]
    columns = header
    rows = body.slice(0, PREVIEW_ROWS)
  } else {
    const reader = new LineReader()
    const lines = [...reader.push(text), ...(isWhole ? reader.end() : [])].slice(0, PREVIEW_ROWS)
    const records: Array<Record<string, unknown>> = []
    for (const line of lines) {
      const parsed = parseNdjsonLine(line)
      if (parsed.ok) records.push(parsed.record)
      else invalidRows++
    }
    columns = [...new Set(records.flatMap((record) => Object.keys(record)))]
    rows = records.map((record) =>
      columns.map((column) => {
        const value = record[column]
        if (value === undefined || value === null) return ""
        return typeof value === "string" ? value : JSON.stringify(value)
      }),
    )
  }

  const known = new Set(["slug", "status", ...seed.branches.map((branch) => branch.alias)])
  return { columns, rows, ignored: columns.filter((column) => !known.has(column)), invalidRows }
}
