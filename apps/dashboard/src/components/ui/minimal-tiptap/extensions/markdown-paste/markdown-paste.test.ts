// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { looksLikeMarkdown } from "./markdown-paste"

describe("looksLikeMarkdown", () => {
  it.each([
    "# Title",
    "some **bold** text",
    "see [the docs](https://docs.test/page)",
    "see [the docs](https://docs.test/page_(one))",
    "- item",
    "1. item",
    "> quote",
    "run `pnpm build`",
  ])("recognizes %s", (text) => {
    const result = looksLikeMarkdown(text)

    expect(result).toBe(true)
  })

  it.each(["plain text", '{"a":[1,2],"b":[3]}', "list[0] and call(1)"])("leaves %s as plain text", (text) => {
    const result = looksLikeMarkdown(text)

    expect(result).toBe(false)
  })

  it.each(['{"a":[1,2],"b":[3]},', "](", "[a](b"])("answers in linear time on one long line of %s", (unit) => {
    const line = unit.repeat(200_000 / unit.length)
    const start = performance.now()

    looksLikeMarkdown(line)

    // The quadratic check took seconds on this length.
    expect(performance.now() - start).toBeLessThan(200)
  })
})
