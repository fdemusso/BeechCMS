// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"

// A component formats through `@/lib/locale` and writes its text with `t`. These patterns are the ways that was
// bypassed before: a fixed locale, the browser's locale, and a message written in the code.
const FORBIDDEN: Array<[string, RegExp]> = [
  ["a locale method without the dashboard locale", /\.toLocale(?:Date|Time)?String\(\s*(?:\)|["'`{])/],
  ["a locale written in the code", /\b(?:toLocale\w*String|localeCompare|toLocale(?:Lower|Upper)Case)\([^)\n]*["'][a-z]{2}(?:-[A-Z]{2})?["']/],
  ["a sort that ignores the dashboard language (use compareText)", /\.localeCompare\(\s*[\w.?]+\s*\)/],
  ["a fixed Intl locale", /new Intl\.(?:NumberFormat|RelativeTimeFormat|Collator|PluralRules|ListFormat)\(\s*["']/],
  ["a toast message written in the code", /\btoast(?:\.\w+)?\(\s*(?:["']|`[^`$]*[A-Za-z]{3})/],
]

const sources = import.meta.glob<string>(
  ["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}", "!/src/**/test/**"],
  { query: "?raw", import: "default", eager: true }
)

/** Sorting by an identifier or a key, where the order must not change with the language. */
const ALLOWED = new Set(["/src/features/dashboard/registry/widget-registry.ts"])

describe("dashboard sources", () => {
  it.each(FORBIDDEN)("contain %s nowhere", (_name, pattern) => {
    const found = Object.entries(sources)
      .filter(([file]) => !ALLOWED.has(file))
      .flatMap(([file, source]) =>
        source.split("\n").flatMap((line, index) => (pattern.test(line) ? [`${file}:${index + 1}`] : []))
      )

    expect(found).toEqual([])
  })
})
