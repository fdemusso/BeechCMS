// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { defineSeed } from "@beechcms/core"

const canGlobally = vi.fn<(permission: string) => boolean>()
vi.mock("@/features/shared/hooks/use-permissions", () => ({
  usePermissions: () => ({ canGlobally }),
}))

import { ImportWizardDialog } from "../../components/import-wizard-dialog"

const WARNING = /requires the global "Upload media" permission/

const postsSeed = defineSeed({
  slug: "posts",
  label: "Posts",
  displayNameAlias: "title",
  branches: [{ id: "br_01", alias: "title", label: "Title", type: "text", requiredOnCreate: true }],
})

describe("ImportWizardDialog upload gate", () => {
  beforeEach(() => {
    canGlobally.mockReset()
  })

  it("shows the upload-permission warning to a caller without media:upload at the global scope", () => {
    canGlobally.mockImplementation((permission) => permission !== "media:upload")

    render(<ImportWizardDialog open onOpenChange={vi.fn()} seed={postsSeed} />)

    expect(screen.getByText(WARNING)).toBeInTheDocument()
  })

  it("shows no warning to a caller holding media:upload at the global scope", () => {
    canGlobally.mockImplementation((permission) => permission === "media:upload")

    render(<ImportWizardDialog open onOpenChange={vi.fn()} seed={postsSeed} />)

    expect(screen.queryByText(WARNING)).not.toBeInTheDocument()
  })
})
