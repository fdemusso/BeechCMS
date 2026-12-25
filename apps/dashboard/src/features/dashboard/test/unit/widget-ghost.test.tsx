// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect } from "vitest"
import { render, screen } from "@testing-library/react"
import { CORE_WIDGET_CONTRACTS, isCoreWidgetAvailable, type DashboardWidgetInstance } from "@beechcms/core"
import "@/features/dashboard/registry/builtin-widgets"
import { WidgetGhost } from "@/features/dashboard/builder/ghosts/widget-ghost"
import { pieShares, seededSeries } from "@/features/dashboard/builder/ghosts/ghost-utils"

const widget = (over: Partial<DashboardWidgetInstance> & Pick<DashboardWidgetInstance, "type">): DashboardWidgetInstance => ({
  id: "w1",
  config: {},
  ...over,
})

describe("seededSeries", () => {
  it("returns the same numbers for the same seed", () => {
    const first = seededSeries("widget-a", 6, 10, 90)

    const second = seededSeries("widget-a", 6, 10, 90)

    expect(second).toEqual(first)
  })

  it("stays inside the requested range", () => {
    const series = seededSeries("widget-b", 200, 30, 80)

    expect(series.every((n) => n >= 30 && n <= 80)).toBe(true)
  })

  it("differs between seeds", () => {
    expect(seededSeries("widget-a", 8, 0, 100)).not.toEqual(seededSeries("widget-c", 8, 0, 100))
  })
})

describe("pie ghost", () => {
  it("draws slices whose shares add up to the whole ring", () => {
    const shares = pieShares("w1", 4)

    expect(shares.reduce((sum, v) => sum + v, 0)).toBeCloseTo(100, 5)
  })

  it("sizes each arc by its share of the circumference", () => {
    const { container } = render(<WidgetGhost widget={widget({ type: "core/pie-chart", config: { seedSlug: "posts" } })} />)

    const arcs = Array.from(container.querySelectorAll("circle[data-share]"))
    const lengths = arcs.map((arc) => Number(arc.getAttribute("stroke-dasharray")?.split(" ")[0]))
    const shares = arcs.map((arc) => Number(arc.getAttribute("data-share")))
    const circumference = 2 * Math.PI * (40 * 0.775)

    // Each dash is its share of the ring minus the same small gap.
    arcs.forEach((_, i) => expect(lengths[i] + 1.2).toBeCloseTo((shares[i] / 100) * circumference, 1))
  })
})

describe("WidgetGhost", () => {
  it("draws the widget's real title in the header", () => {
    render(<WidgetGhost widget={widget({ type: "core/line-chart", config: { seedSlug: "posts" } })} />)

    expect(screen.getByText("Line Chart")).toBeInTheDocument()
  })

  it("prefers the title the user gave the widget", () => {
    render(<WidgetGhost widget={widget({ type: "core/pie-chart", title: "Mix", config: { seedSlug: "posts" } })} />)

    expect(screen.getByText("Mix")).toBeInTheDocument()
  })

  it("shows the bound seed as a tag", () => {
    render(<WidgetGhost widget={widget({ type: "core/data-table", config: { seedSlug: "articles" } })} />)

    expect(screen.getByText("articles")).toBeInTheDocument()
  })

  it.each([
    ["needs-setup", "Needs setup"],
    ["invalid", "Not configured correctly"],
  ] as const)("tags a widget in the %s state", (status, label) => {
    render(<WidgetGhost widget={widget({ type: "core/data-table", config: { seedSlug: "" } })} status={status} />)

    expect(screen.getByText(label)).toBeInTheDocument()
  })

  it.each(Object.keys(CORE_WIDGET_CONTRACTS).filter(isCoreWidgetAvailable))("shows the tag of a broken %s", (type) => {
    render(<WidgetGhost widget={widget({ type })} status="invalid" />)

    expect(screen.getByText("Not configured correctly")).toBeInTheDocument()
  })

  it("draws a note with its real text", () => {
    render(<WidgetGhost widget={widget({ type: "core/text", config: { content: "Remember the launch" } })} />)

    expect(screen.getByText("Remember the launch")).toBeInTheDocument()
  })

  it("draws an unknown widget type as an unavailable placeholder, never as a blank", () => {
    render(<WidgetGhost widget={widget({ type: "custom/unknown-widget" })} />)

    expect(screen.getByText("custom/unknown-widget")).toBeInTheDocument()
  })

  it("draws a custom (registered-looking) type through the generic card without crashing", () => {
    const { container } = render(<WidgetGhost widget={widget({ type: "core/ai-insights" })} />)

    expect(container.firstChild).not.toBeNull()
  })

  it("is hidden from assistive technology: a ghost is a picture, not content", () => {
    const { container } = render(<WidgetGhost widget={widget({ type: "core/stat", config: { statKey: "total" } })} />)

    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull()
  })

  it("draws the same skeleton for the same widget id, so the drag overlay matches the original", () => {
    const first = render(<WidgetGhost widget={widget({ type: "core/bar-chart", config: { seedSlug: "x" } })} />)
    const second = render(<WidgetGhost widget={widget({ type: "core/bar-chart", config: { seedSlug: "x" } })} />)

    expect(second.container.innerHTML).toBe(first.container.innerHTML)
  })
})
