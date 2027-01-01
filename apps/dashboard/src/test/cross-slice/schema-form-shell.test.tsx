// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { describe, it, expect, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode, MouseEventHandler } from "react"
import type { Branch } from "@beechcms/core"
import type { SchemaFormViewModel, SchemaFormCapabilities } from "@/features/entry-editor"

interface PassthroughProps {
  children?: ReactNode
}

interface ButtonLikeProps extends PassthroughProps {
  onClick?: MouseEventHandler
}

interface AlertDialogProps extends PassthroughProps {
  open?: boolean
}

const { Passthrough, ClickableChild } = vi.hoisted(() => ({
  Passthrough: ({ children }: PassthroughProps) => <div>{children}</div>,
  ClickableChild: ({ children, onClick }: ButtonLikeProps) => (
    <button onClick={onClick}>{children}</button>
  ),
}))

vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: Passthrough,
  TooltipTrigger: Passthrough,
  TooltipContent: Passthrough,
}))

vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ children, open }: AlertDialogProps) => (open ? <div role="alertdialog">{children}</div> : null),
  AlertDialogContent: Passthrough,
  AlertDialogHeader: Passthrough,
  AlertDialogTitle: Passthrough,
  AlertDialogDescription: Passthrough,
  AlertDialogFooter: Passthrough,
  AlertDialogCancel: ClickableChild,
  AlertDialogAction: ClickableChild,
}))

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: Passthrough,
  DropdownMenuTrigger: Passthrough,
  DropdownMenuContent: Passthrough,
  DropdownMenuItem: ClickableChild,
}))

vi.mock("@/features/backrefs", () => ({
  ReferencedByPanel: () => <div data-testid="referenced-by-panel" />,
}))

vi.mock("@/features/entry-editor/builder/builder-pane", () => ({
  BuilderPane: () => <div data-testid="builder-pane" />,
}))

vi.mock("@/components/fields", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/fields")>()),
  FieldEdit: ({ branch }: { branch: { alias: string } }) => <input aria-label={`field-${branch.alias}`} />,
}))

import { SchemaFormShell } from "@/features/entry-editor"

vi.mock("@/features/shared/hooks/use-permissions", () => ({ usePermissions: () => ({ can: () => true, canAnywhere: () => true, effective: {} }) }))

const branchTitle: Branch = { id: "br_title", alias: "title", label: "Title", type: "text" }

const layout = {
  version: 1 as const,
  tabs: [
    {
      id: "tab-1",
      label: "Tab",
      sections: [
        {
          id: "sec-1",
          label: "Section",
          columns: [
            { id: "col-1", fields: [{ branchId: "br_title" }] },
          ],
        },
      ],
    },
  ],
}

const allCapabilitiesTrue: SchemaFormCapabilities = {
  drafts: true,
  backrefs: true,
  delete: true,
  layoutBuilder: true,
  dangerZone: false,
}

function buildViewModel(overrides: Partial<SchemaFormViewModel> = {}): SchemaFormViewModel {
  return {
    t: ((key: string) => key) as SchemaFormViewModel["t"],
    title: "Edit entry",
    isCreate: false,
    seed: { label: "Post", slug: "posts" },
    layout,
    branchById: { br_title: branchTitle },
    formData: {},
    fieldErrors: {},
    isSeedLoading: false,
    isLoadingEntry: false,
    errorEntry: null,
    notFoundLabel: "Seed not found",
    handleInputChange: vi.fn(),
    handleSubmit: vi.fn(),
    isBusy: false,
    hasPendingValues: false,
    reportPendingValue: () => {},
    saveLabel: "Save",
    goBack: vi.fn(),
    closeGuard: {
      blocker: { state: "unblocked", reset: vi.fn(), proceed: vi.fn() } as unknown as SchemaFormViewModel["closeGuard"]["blocker"],
      isAsking: false,
      requestClose: () => true,
      stay: vi.fn(),
      leave: () => true,
      release: vi.fn(),
      arm: vi.fn(),
    },
    capabilities: allCapabilitiesTrue,
    effectiveDraftContext: false,
    hasPendingDraftNotice: false,
    hasSaveDropdown: false,
    isPublishing: false,
    isDiscarding: false,
    showDiscardConfirm: false,
    setShowDiscardConfirm: vi.fn(),
    handlePublishDraft: vi.fn(),
    handleDiscardDraft: vi.fn(),
    navigate: vi.fn(),
    schemaSlug: "posts",
    entryId: "e1",
    isDeleting: false,
    handleDelete: vi.fn(),
    hasRestrictedRefs: false,
    setHasRestrictedRefs: vi.fn(),
    canEditLayoutFlag: true,
    builderMode: false,
    setBuilderMode: vi.fn(),
    ...overrides,
  }
}

describe("SchemaFormShell", () => {
  it("renders fields via LayoutRenderer when all capabilities are enabled", () => {
    render(<SchemaFormShell vm={buildViewModel()} open />)

    expect(screen.getByLabelText("field-title")).toBeInTheDocument()
  })

  describe("while a field is still uploading", () => {
    const secondTab = { ...layout.tabs[0], id: "tab-2", label: "Second", sections: [{ id: "sec-2", label: "More", columns: [{ id: "col-2", fields: [{ branchId: "br_body" }] }] }] }
    const twoTabs = {
      layout: { ...layout, tabs: [layout.tabs[0], secondTab] },
      branchById: { br_title: branchTitle, br_body: { ...branchTitle, id: "br_body", alias: "body" } },
    }

    it("the save button is disabled", () => {
      render(<SchemaFormShell vm={buildViewModel({ hasPendingValues: true })} open />)

      const save = screen.getByRole("button", { name: "Save" })

      expect(save).toBeDisabled()
    })

    // A tab normally unmounts the fields of the others, and an upload ends with its field.
    it.each([[true, 1], [false, 0]])("pending %s: changing tab leaves %i field of the first one alive", async (hasPendingValues, alive) => {
      const user = userEvent.setup()
      render(<SchemaFormShell vm={buildViewModel({ ...twoTabs, hasPendingValues })} open />)

      await user.click(screen.getByRole("tab", { name: "Second" }))

      expect(screen.getByLabelText("field-body")).toBeInTheDocument()
      expect(screen.queryAllByLabelText("field-title")).toHaveLength(alive)
    })
  })

  it("hides the delete button when capabilities.delete is false", () => {
    const vm = buildViewModel({
      capabilities: { ...allCapabilitiesTrue, delete: false },
    })
    render(<SchemaFormShell vm={vm} open />)

    expect(screen.queryByRole("button", { name: "common.action.delete" })).not.toBeInTheDocument()
  })

  it("the Delete button calls handleDelete directly and mounts no confirmation dialog", () => {
    const handleDelete = vi.fn()
    render(<SchemaFormShell vm={buildViewModel({ handleDelete })} open />)

    fireEvent.click(screen.getByRole("button", { name: "common.action.delete" }))

    expect(handleDelete).toHaveBeenCalledTimes(1)
    expect(screen.queryByText("content.editor.deleteTitle")).not.toBeInTheDocument()
  })

  it("hides draft notices and the save-draft dropdown when capabilities.drafts is false", () => {
    const vm = buildViewModel({
      capabilities: { ...allCapabilitiesTrue, drafts: false },
      effectiveDraftContext: true,
      hasPendingDraftNotice: true,
      hasSaveDropdown: true,
      showDiscardConfirm: true,
    })
    render(<SchemaFormShell vm={vm} open />)

    expect(screen.queryByText("content.editor.draftModeNotice")).not.toBeInTheDocument()
    expect(screen.queryByText("content.editor.pendingDraftNotice")).not.toBeInTheDocument()
    expect(screen.queryByText("content.editor.discardDraft.title")).not.toBeInTheDocument()
    expect(screen.queryByText("common.openMenu")).not.toBeInTheDocument()
  })

  it("hides the ReferencedByPanel when capabilities.backrefs is false", () => {
    const vm = buildViewModel({ capabilities: { ...allCapabilitiesTrue, backrefs: false } })
    render(<SchemaFormShell vm={vm} open />)

    expect(screen.queryByTestId("referenced-by-panel")).not.toBeInTheDocument()
  })

  it("hides the layout-builder pencil and pane when capabilities.layoutBuilder is false", () => {
    const vm = buildViewModel({
      capabilities: { ...allCapabilitiesTrue, layoutBuilder: false },
      builderMode: true,
    })
    render(<SchemaFormShell vm={vm} open />)

    expect(screen.queryByText("layoutBuilder.editLayout")).not.toBeInTheDocument()
    expect(screen.queryByTestId("builder-pane")).not.toBeInTheDocument()
  })

  it("renders dangerZoneSlot when capabilities.dangerZone=true and isCreate=false", async () => {
    const vm = buildViewModel({
      capabilities: { ...allCapabilitiesTrue, dangerZone: true },
      isCreate: false,
      dangerZoneSlot: <div data-testid="danger-zone-slot">Danger</div>,
    })
    render(<SchemaFormShell vm={vm} open />)
    const user = userEvent.setup()
    await user.click(screen.getByRole("tab", { name: /dangerZone/i }))
    expect(await screen.findByTestId("danger-zone-slot")).toBeInTheDocument()
  })

  it("hides dangerZoneSlot when capabilities.dangerZone=false", () => {
    const vm = buildViewModel({
      capabilities: { ...allCapabilitiesTrue, dangerZone: false },
      isCreate: false,
      dangerZoneSlot: <div data-testid="danger-zone-slot">Danger</div>,
    })
    render(<SchemaFormShell vm={vm} open />)
    expect(screen.queryByTestId("danger-zone-slot")).not.toBeInTheDocument()
  })

  it("hides dangerZoneSlot in create mode even when dangerZone=true", () => {
    const vm = buildViewModel({
      capabilities: { ...allCapabilitiesTrue, dangerZone: true },
      isCreate: true,
      dangerZoneSlot: <div data-testid="danger-zone-slot">Danger</div>,
    })
    render(<SchemaFormShell vm={vm} open />)
    expect(screen.queryByTestId("danger-zone-slot")).not.toBeInTheDocument()
  })

  it("renders draftModeNotice banner in create mode when isDraftContext is true", () => {
    const vm = buildViewModel({
      capabilities: { ...allCapabilitiesTrue, drafts: true },
      isCreate: true,
      isDraftContext: true,
    })
    render(<SchemaFormShell vm={vm} open />)
    expect(screen.getByText("content.editor.draftModeNotice")).toBeInTheDocument()
  })

  it("opens again when it is reopened after a close that has not unmounted it yet", async () => {
    const vm = buildViewModel()
    const user = userEvent.setup()
    const { rerender } = render(<SchemaFormShell vm={vm} open />)
    await user.keyboard("{Escape}")
    // The route closes the dialog but the host keeps it mounted for a moment (use-content-list-modals), so a
    // quick reopen reaches the same instance, which must not stay in its "closing" state.
    rerender(<SchemaFormShell vm={vm} open={false} />)

    rerender(<SchemaFormShell vm={vm} open />)

    expect(await screen.findByRole("dialog")).toBeInTheDocument()
  })
})
