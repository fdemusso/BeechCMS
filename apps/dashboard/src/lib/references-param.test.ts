// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { Seed } from "@beechcms/core"
import { REFERENCES_PARAM, REFERENCES_PREFILTER_CONDITION_ID, referencesFilter, referencingEntriesPath } from "./references-param"

const TARGET = "5b0a6b3e-2f4e-4c1a-9a53-0c9d3f1e7a01"

const tickets: Seed = {
  slug: "tickets",
  label: "Ticket",
  displayNameAlias: "title",
  branches: [
    { id: "br_01", alias: "title", label: "Title", type: "text" },
    { id: "br_02", alias: "customer", label: "Customer", type: "relation", targetSeed: "customers" },
    { id: "br_03", alias: "watchers", label: "Watchers", type: "relation", targetSeed: "customers", multiple: true },
    { id: "br_04", alias: "owner", label: "Owner", type: "relation", targetSeed: "customers", policies: { filter: false } },
  ],
}

describe("referencesFilter", () => {
  it("reads back the filter of the path built for a single relation", () => {
    const param = new URL(referencingEntriesPath("tickets", "customer", TARGET), "http://localhost").searchParams.get(REFERENCES_PARAM)

    const filter = referencesFilter(tickets, param)

    expect(filter).toEqual({
      columnId: "customer",
      label: "Customer",
      type: "text",
      conditions: [{ id: REFERENCES_PREFILTER_CONDITION_ID, op: "eq", value: TARGET }],
    })
  })

  it.each([
    ["no param", null],
    ["a param without an id separator", "customer"],
    ["an unknown field", `ghost:${TARGET}`],
    ["a field that is not a relation", `title:${TARGET}`],
    ["a multiple relation", `watchers:${TARGET}`],
    ["a relation that cannot be filtered", `owner:${TARGET}`],
  ])("ignores %s", (_name, param) => {
    const filter = referencesFilter(tickets, param)

    expect(filter).toBeNull()
  })
})
