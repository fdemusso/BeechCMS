// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, describe, expect, it } from "vitest"
import i18n from "i18next"
import { formatSum, getDateGroupValue } from "@/lib/dynamic-columns-aggregation"

const translate = (key: string) => key

afterEach(async () => {
  await i18n.changeLanguage("en")
})

describe.each([
  ["en", "June 2026", "Σ 1,234.5 · content.table.itemCount"],
  ["de", "Juni 2026", "Σ 1.234,5 · content.table.itemCount"],
])("table groups in %s", (language, month, sum) => {
  it("names a date group and writes a group sum in that language", async () => {
    await i18n.changeLanguage(language)

    const result = [getDateGroupValue("2026-06-04"), formatSum(1234.5, 2, translate)]

    expect(result).toEqual([month, sum])
  })
})
