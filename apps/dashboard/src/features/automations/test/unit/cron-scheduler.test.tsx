// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { act, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { FormProvider, useForm, type UseFormReturn } from "react-hook-form"
import { describe, expect, it } from "vitest"
import { TriggerSection } from "../../components/automation-editor/trigger-section"
import { DEFAULT_WHEN_GROUP, type AutomationFormValues, type TriggerForm } from "../../schema/automation.schema"

function renderTriggers(trigger: TriggerForm) {
  let form!: UseFormReturn<AutomationFormValues>
  function Host() {
    form = useForm<AutomationFormValues>({ defaultValues: { triggers: [trigger], trigger_conditions: DEFAULT_WHEN_GROUP, actions: [] } })
    return (
      <FormProvider {...form}>
        <TriggerSection seedBranches={[]} />
      </FormProvider>
    )
  }
  render(<Host />)
  return { form, cron: () => form.getValues("triggers.0.cron") }
}

const preset = (name: string) => screen.getByRole("button", { name })
const advancedInput = () => screen.getByPlaceholderText("0 9 * * 1")

describe("cron trigger schedule", () => {
  it("starts at 09:00 every day when the user picks the cron event", async () => {
    const user = userEvent.setup()
    const { cron } = renderTriggers({ event: "create", cron: "" })

    await user.click(screen.getByRole("button", { name: "Entry created" }))
    await user.click(screen.getByRole("button", { name: "Scheduled (cron)" }))

    expect(cron()).toBe("0 9 * * *")
    expect(screen.queryByText("Cron expression is required")).toBeNull()
  })

  it("writes the expression of the chosen preset and keeps the time across presets", async () => {
    const user = userEvent.setup()
    const { cron } = renderTriggers({ event: "cron", cron: "30 8 * * *" })

    await user.click(preset("Weekly"))
    expect(cron()).toBe("30 8 * * 1")
    await user.click(preset("Hourly"))
    expect(cron()).toBe("0 * * * *")
    await user.click(preset("Monthly"))
    expect(cron()).toBe("30 8 1 * *")
  })

  it("keeps the typed time when leaving advanced mode", async () => {
    const user = userEvent.setup()
    const { cron } = renderTriggers({ event: "cron", cron: "45 7 * * 1-5" })

    await user.clear(advancedInput())
    await user.type(advancedInput(), "15 6 * * 2-4")
    await user.click(preset("Daily"))

    expect(cron()).toBe("15 6 * * *")
  })

  it("stays in advanced mode while the text passes through a preset expression", async () => {
    const user = userEvent.setup()
    const { cron } = renderTriggers({ event: "cron", cron: "0 9 * * *" })

    await user.click(preset("Cron / Advanced"))
    await user.clear(advancedInput())
    await user.type(advancedInput(), "0 9 * * 1-5")

    expect(advancedInput()).toHaveValue("0 9 * * 1-5")
    expect(cron()).toBe("0 9 * * 1-5")
  })

  it("follows a form reset", async () => {
    const user = userEvent.setup()
    const { form, cron } = renderTriggers({ event: "cron", cron: "30 8 * * *" })

    act(() => form.reset({ triggers: [{ event: "cron", cron: "15 10 * * 3" }], trigger_conditions: DEFAULT_WHEN_GROUP, actions: [] }))
    expect(cron()).toBe("15 10 * * 3")

    await user.click(preset("Monthly"))
    expect(cron()).toBe("15 10 1 * *")
  })
})
