// @vitest-environment node

// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, afterAll, beforeAll } from "vitest"
import i18n from "i18next"
import { formatNumber } from "@/components/fields/display/number-format"

// The expected strings are the two conventions: "1,234.5" in English, "1.234,5" in Italian.
describe.each([
  ["en", { currency: "€42.50", compact: "1.5M", exact: "3.142", rounded: "1.23", grouped: "1,000,000" }],
  ["it", { currency: "42,50\u00a0€", compact: "1,5\u00a0Mln", exact: "3,142", rounded: "1,23", grouped: "1.000.000" }],
])("formatNumber in %s", (language, expected) => {
  beforeAll(async () => {
    await i18n.changeLanguage(language)
  })
  afterAll(async () => {
    await i18n.changeLanguage("en")
  })

  it("formats a currency", () => {
    const result = formatNumber(42.5, { format: "currency", currency: "EUR" })

    expect(result).toBe(expected.currency)
  })

  it("divides a whole percentage by 100", () => {
    const result = formatNumber(50, { format: "percentage" })

    expect(result).toBe("50%")
  })

  it("formats in compact notation", () => {
    const result = formatNumber(1500000, { format: "compact" })

    expect(result).toBe(expected.compact)
  })

  it("applies the exact number of decimals", () => {
    const result = formatNumber(3.14159, { decimals: 3 })

    expect(result).toBe(expected.exact)
  })

  it("adds a custom prefix or suffix", () => {
    const results = [formatNumber(42, { prefix: "USD" }), formatNumber(42, { suffix: "kg" })]

    expect(results).toEqual(["USD 42", "42 kg"])
  })

  it("keeps at most two decimals without options", () => {
    const result = formatNumber(1.23456)

    expect(result).toBe(expected.rounded)
  })

  it("applies the grouping option", () => {
    const results = [formatNumber(1000000, { grouping: false }), formatNumber(1000000, { grouping: true })]

    expect(results).toEqual(["1000000", expected.grouped])
  })
})
