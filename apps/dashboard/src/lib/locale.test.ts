// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterEach, describe, expect, it } from "vitest"
import i18n from "i18next"
import { compareText, epochToMs, formatBucketLabel, formatDay, formatDecimal, toDate, uiLocale } from "@/lib/locale"

afterEach(async () => {
  await i18n.changeLanguage("en")
})

describe("uiLocale", () => {
  it.each([
    ["de-AT", "de-AT"],
    ["it", "it"],
    ["pt-BR", "en"],
    ["", "en"],
  ])("formats %j as %j", (language, expected) => {
    const locale = uiLocale(language)

    expect(locale).toBe(expected)
  })
})

describe("formatters", () => {
  it.each([
    ["en", "12,345.5", "Aug 7, 2026"],
    ["it", "12.345,5", "7 ago 2026"],
  ])("follow the chosen language (%s)", async (language, number, day) => {
    await i18n.changeLanguage(language)

    const result = [formatDecimal(12345.5), formatDay(new Date(2026, 7, 7, 12))]

    expect(result).toEqual([number, day])
  })

  it("orders text in the dashboard language, ignoring case and accents on request", () => {
    const result = compareText("Ancora", "àncora", { sensitivity: "base" })

    expect(result).toBe(0)
  })
})

describe("epochToMs", () => {
  it.each([
    [1786137500, 1786137500000],
    [1786137500000, 1786137500000],
  ])("reads %d as %d milliseconds", (value, expected) => {
    const result = epochToMs(value)

    expect(result).toBe(expected)
  })

  it("is applied by toDate to epoch seconds written as text", () => {
    const result = toDate("1786137500")

    expect(result.getTime()).toBe(1786137500000)
  })
})

describe("formatBucketLabel", () => {
  it.each([
    ["en", ["Jun 4", "Jun 2026", "enterprise"]],
    ["it", ["4 giu", "giu 2026", "enterprise"]],
  ])("writes day and month buckets in the chosen language and leaves other labels (%s)", async (language, expected) => {
    await i18n.changeLanguage(language)

    const result = ["2026-06-04", "2026-06", "enterprise"].map(formatBucketLabel)

    expect(result).toEqual(expected)
  })
})
