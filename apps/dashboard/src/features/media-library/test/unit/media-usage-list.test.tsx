// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import type { MediaUsageReport, MediaUsageSource } from "@beechcms/core"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: "en" },
  }),
}))

import { MediaUsageList } from "../../components/media-usage-list"

const ENTRY_ID = "33333333-3333-4333-8333-333333333333"
const TEMPLATE_ID = "44444444-4444-4444-8444-444444444444"

function entry(overrides: Partial<Extract<MediaUsageSource, { kind: "entry" }>> = {}): MediaUsageSource {
  return {
    kind: "entry",
    seedSlug: "posts",
    seedLabel: "Posts",
    entryId: ENTRY_ID,
    title: "Launch post",
    fields: [{ alias: "cover", label: "Cover" }, { alias: "gallery", label: "Gallery" }],
    state: "live",
    ...overrides,
  }
}

function report(sources: MediaUsageSource[], hiddenCount = 0): MediaUsageReport {
  return { key: "photo.png", total: sources.length + hiddenCount, sources, hiddenCount }
}

function renderList(usage: MediaUsageReport, onNavigate?: () => void) {
  render(
    <MemoryRouter>
      <MediaUsageList report={usage} onNavigate={onNavigate} />
    </MemoryRouter>,
  )
}

describe("MediaUsageList", () => {
  it("links a live entry to its page with the seed label, the field labels and a published badge", () => {
    renderList(report([entry()]))

    expect(screen.getByRole("link", { name: "Launch post" })).toHaveAttribute("href", `/content/posts/${ENTRY_ID}`)
    expect(screen.getByText("Posts · Cover, Gallery")).toBeInTheDocument()
    expect(screen.getByText("status.published")).toBeInTheDocument()
  })

  it("shows the draft badge for a draft entry", () => {
    renderList(report([entry({ state: "draft" })]))

    expect(screen.getByText("status.draft")).toBeInTheDocument()
    expect(screen.queryByText("status.published")).not.toBeInTheDocument()
  })

  it("links a trashed entry to the trash page and shows In trash instead of a badge", () => {
    renderList(report([entry({ state: "trash" })]))

    expect(screen.getByRole("link", { name: "Launch post" })).toHaveAttribute("href", "/content/posts/trash")
    expect(screen.getByText("mediaLibrary.usage.inTrash")).toBeInTheDocument()
    expect(screen.queryByText("status.published")).not.toBeInTheDocument()
  })

  it("names an entry without a title with usage.untitled", () => {
    renderList(report([entry({ title: null })]))

    expect(screen.getByRole("link", { name: "mediaLibrary.usage.untitled" })).toBeInTheDocument()
  })

  it("links a template to its entry-templates page", () => {
    renderList(report([{ kind: "entry_template", seedSlug: "posts", seedLabel: "Posts", templateId: TEMPLATE_ID, name: "Press release" }]))

    expect(screen.getByRole("link", { name: "Press release" })).toHaveAttribute("href", `/content/posts/entry-templates/${TEMPLATE_ID}`)
  })

  it("shows an avatar without a name as plain text with no link", () => {
    renderList(report([{ kind: "avatar", userId: "u1", name: null }]))

    expect(screen.getByText("mediaLibrary.usage.avatar")).toBeInTheDocument()
    expect(screen.queryByRole("link")).not.toBeInTheDocument()
  })

  it("shows the hidden count when sources sit in seeds the viewer cannot open", () => {
    renderList(report([entry()], 2))

    expect(screen.getByText('mediaLibrary.usage.hidden {"count":2}')).toBeInTheDocument()
  })

  it("shows only usage.none when the file is used nowhere", () => {
    renderList(report([]))

    expect(screen.getByText("mediaLibrary.usage.none")).toBeInTheDocument()
    expect(screen.queryByRole("list")).not.toBeInTheDocument()
  })

  it("calls onNavigate when a link is followed", () => {
    const onNavigate = vi.fn()
    renderList(report([entry()]), onNavigate)

    fireEvent.click(screen.getByRole("link", { name: "Launch post" }))

    expect(onNavigate).toHaveBeenCalledTimes(1)
  })
})
