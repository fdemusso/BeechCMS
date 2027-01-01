// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import i18n from "i18next"
import { JsonDisplay } from "@/components/fields/display/json"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { ExpandableCell } from "@/components/ui/expandable-cell"
import { WidgetErrorBoundary } from "@/features/dashboard/components/widget-error-boundary"
import { AIInsights } from "@/features/dashboard/components/ai-insights"
import type { Branch } from "@beechcms/core"

// German, so that neither the Italian nor the English that used to be in the code can pass.
describe("components that had their text in the code", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("de")
  })
  afterAll(async () => {
    await i18n.changeLanguage("en")
  })

  it("the expandable cell explains itself in the dashboard language", () => {
    render(<ExpandableCell content="a long enough text" maxLength={3} />)

    expect(screen.getByRole("button")).toHaveAttribute("title", "Zum Ausklappen darüberfahren oder klicken")
  })

  it("the JSON field reports invalid JSON in the dashboard language", () => {
    render(<JsonDisplay branch={{ id: "br_01", alias: "meta", label: "Meta", type: "json" } as Branch} value="{" />)

    expect(screen.getByText("Ungültiges JSON")).toBeInTheDocument()
  })

  it("the dialog close button is named in the dashboard language", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Titel</DialogTitle>
          <DialogDescription>Text</DialogDescription>
        </DialogContent>
      </Dialog>
    )

    expect(screen.getByRole("button", { name: "Schließen" })).toBeInTheDocument()
  })

  it("a crashed widget says so in the dashboard language", () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const Broken = () => {
      throw new Error("boom")
    }

    render(
      <WidgetErrorBoundary widgetId="w1">
        <Broken />
      </WidgetErrorBoundary>
    )

    expect(screen.getByText("Widget nicht verfügbar")).toBeInTheDocument()
  })

  it("the AI insights card is written in the dashboard language", () => {
    render(<AIInsights />)

    expect(screen.getByRole("button", { name: "Jetzt optimieren" })).toBeInTheDocument()
    expect(screen.getByText("Vorschlag:")).toBeInTheDocument()
  })
})
