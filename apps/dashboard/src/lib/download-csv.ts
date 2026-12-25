// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { encodeCsvRow } from "@beechcms/core"

/**
 * Downloads rows as a CSV file. For reports a person opens in a spreadsheet: cells that would run
 * as a formula are neutralized, since error messages echo the imported or submitted values.
 */
export function downloadCsv(filename: string, rows: string[][]): void {
  const csv = rows.map((cells) => encodeCsvRow(cells, { neutralizeFormulas: true })).join("")
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }))
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}
