// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { errorsUnder } from "./sub-field-errors"

describe("errorsUnder", () => {
  it("re-keys cover.alt as alt under cover", () => {
    const errors = { "cover.alt": "Required" }

    const scoped = errorsUnder(errors, "cover")

    expect(scoped).toEqual({ alt: "Required" })
  })

  it("keeps the row index: gallery[0].image becomes [0].image under gallery", () => {
    const errors = { "gallery[0].image": "Required" }

    const scoped = errorsUnder(errors, "gallery")

    expect(scoped).toEqual({ "[0].image": "Required" })
  })

  it("re-keys [0].image as image under the row prefix [0]", () => {
    const errors = { "[0].image": "Required" }

    const scoped = errorsUnder(errors, "[0]")

    expect(scoped).toEqual({ image: "Required" })
  })

  it("ignores a key with a look-alike prefix and the key equal to the prefix", () => {
    const errors = { "cover_2.alt": "Other field", cover: "The group itself" }

    const scoped = errorsUnder(errors, "cover")

    expect(scoped).toEqual({})
  })

  it("returns an empty object for undefined errors", () => {
    const scoped = errorsUnder(undefined, "cover")

    expect(scoped).toEqual({})
  })
})
