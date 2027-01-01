// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { fitImage } from "./fit-image"

describe("fitImage", () => {
  it.each([
    ["keeps an image that fits", { width: 480, height: 220 }, 800, { width: 480, height: 220 }],
    ["reduces a wide one to the editor", { width: 1600, height: 400 }, 800, { width: 800, height: 200 }],
    ["reduces a tall one to the maximum height", { width: 600, height: 1200 }, 800, { width: 300, height: 600 }],
    ["ignores an editor width that is not known yet", { width: 1600, height: 400 }, 0, { width: 1600, height: 400 }],
    ["ignores an editor width that is not a number", { width: 1600, height: 400 }, NaN, { width: 1600, height: 400 }],
  ])("%s", (_case, natural, maxWidth, expected) => {
    const size = fitImage(natural, maxWidth, 600)

    expect(size).toEqual(expected)
  })
})
