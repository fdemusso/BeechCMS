// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import { buildCron, parseCronToState } from "../../components/automation-editor/cron-schedule"

describe("parseCronToState", () => {
  it.each([
    ["0 * * * *", "hourly"],
    ["5 9 * * *", "daily"],
    ["5 9 * * 3", "weekly"],
    ["5 9 12 * *", "monthly"],
  ])("recognises %s as %s, and buildCron writes it back", (cron, preset) => {
    const state = parseCronToState(cron)

    expect(state.preset).toBe(preset)
    expect(buildCron(state)).toBe(cron)
  })

  it("pads the time the way the selects list it", () => {
    const state = parseCronToState("5 9 * * *")

    expect(state).toMatchObject({ hour: "09", minute: "05" })
  })

  it.each(["", "not a cron", "*/15 * * * *", "0 9 * * 1-5", "0 9 1 6 *", "30 * * * *"])("leaves %j to the advanced mode", (cron) => {
    const state = parseCronToState(cron)

    expect(state.preset).toBe("advanced")
    expect(buildCron(state)).toBeNull()
  })

  it("keeps the readable part of an advanced expression", () => {
    const state = parseCronToState("45 7 * * 1-5")

    expect(state).toMatchObject({ preset: "advanced", hour: "07", minute: "45" })
  })
})
