// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** The decisions behind the content table's columns, without rendering. What they look like: dynamic-columns.test.tsx. */

import { describe, expect, it } from "vitest"
import type { Seed } from "@beechcms/core"
import { CANONICAL_SEEDS } from "@beechcms/testing"
import { booleanAggFn } from "./dynamic-columns-aggregation"
import { branchColumnBehavior, branchDisplay, DEFAULT_DATE_GROUP_PRECISION } from "./dynamic-columns"

type SeedBranch = Seed["branches"][number]

const posts = CANONICAL_SEEDS.find((seed) => seed.slug === "posts")!
const branchNamed = (alias: string) => posts.branches.find((branch) => branch.alias === alias)!
const branchOf = (type: SeedBranch["type"], options: Partial<SeedBranch> = {}): SeedBranch => ({ id: "br_90", alias: "field", label: "Field", type, ...options })

describe("branchColumnBehavior", () => {
  it.each([
    ["a multiple-choice tags field", branchNamed("tags"), { enableSorting: false, aggregationFn: "count" }],
    ["a single-choice tags field", branchNamed("priority"), { getGroupingValue: expect.any(Function), aggregationFn: "count" }],
    ["a date", branchOf("date"), { getGroupingValue: expect.any(Function), aggregationFn: "count" }],
    ["a boolean", branchOf("boolean"), { aggregationFn: booleanAggFn }],
    ["a number", branchOf("number"), { aggregationFn: "sum" }],
    ["a text", branchOf("text"), { aggregationFn: "count" }],
  ])("sets how the column of %s sorts, groups and aggregates", (_name, branch, expected) => {
    const behavior = branchColumnBehavior(branch, DEFAULT_DATE_GROUP_PRECISION)

    expect(behavior).toEqual(expected)
  })
})

describe("branchDisplay", () => {
  it("truncates a text at the given length", () => {
    const branch = branchOf("text")

    const display = branchDisplay(branch, 30)

    expect(display).toEqual({ branch, options: { maxLength: 30 } })
  })

  it("gives a plain number the decimals found in the data", () => {
    const display = branchDisplay(branchOf("number"), 2)

    expect(display).toMatchObject({ branch: { numberOptions: { decimals: 2 } }, options: undefined })
  })

  it.each([
    ["with its own decimals", { decimals: 0 }],
    ["shown as a rating", { control: "rating" }],
    ["with another format", { format: "percent" }],
  ] as [string, SeedBranch["numberOptions"]][])("leaves a number %s as it is", (_name, numberOptions) => {
    const branch = branchOf("number", { numberOptions })

    const display = branchDisplay(branch, 2)

    expect(display).toEqual({ branch, options: undefined })
  })

  it("leaves the branch as it is without a length", () => {
    const branch = branchOf("number")

    const display = branchDisplay(branch, undefined)

    expect(display).toEqual({ branch, options: undefined })
  })
})
