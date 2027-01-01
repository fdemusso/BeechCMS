// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it } from "vitest"
import type { TFunction } from "i18next"
import type { DashboardLayout, WidgetConfigIssue } from "@beechcms/core"
import { invalidWidgetsText } from "@/features/dashboard/builder/invalid-widgets-text"

const t = ((key: string, values?: Record<string, unknown>) =>
  values ? `${key} ${JSON.stringify(values)}` : key) as unknown as TFunction

function issue(widgetId: string, widgetType = "acme/gone"): WidgetConfigIssue {
  return { widgetId, widgetType, code: "unknown_type", option: "", expected: "", received: "", message: "" }
}

function layoutWith(title?: string): DashboardLayout {
  const widget = { id: "widget-1", type: "acme/gone", config: {}, ...(title ? { title } : {}) }
  const section = { id: "section-1", columns: [{ id: "column-1", widgets: [widget] }] }
  return { version: 1, pages: [{ id: "page-1", label: "Home", sections: [section] }] } as unknown as DashboardLayout
}

describe("invalidWidgetsText", () => {
  it("names the widget by its title", () => {
    const text = invalidWidgetsText(layoutWith("Sales"), [issue("widget-1")], t)

    expect(text).toContain('"title":"Sales"')
    expect(text).not.toContain("moreWidgets")
  })

  it("names by its type a widget with no title and no definition", () => {
    const text = invalidWidgetsText(layoutWith(), [issue("widget-1")], t)

    expect(text).toContain('"title":"acme/gone"')
  })

  it("counts the other broken widgets, not their issues", () => {
    const issues = [issue("widget-1"), issue("widget-1"), issue("widget-2"), issue("widget-3"), issue("widget-3")]

    const text = invalidWidgetsText(layoutWith("Sales"), issues, t)

    expect(text).toContain('dashboard.builder.save.moreWidgets {"count":2}')
  })
})
