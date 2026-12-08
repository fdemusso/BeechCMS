// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// @vitest-environment node

import { describe, it, expect } from "vitest"

import * as LoginFormIndex from "@/features/auth"
import * as NotificationsIndex from "@/features/notifications"
import * as ContentDeleteDialogIndex from "@/features/content-delete-dialog"
import * as ContentToolbarIndex from "@/features/content-toolbar"
import * as ContentTransferIndex from "@/features/content-transfer"
import * as EntryTemplatesIndex from "@/features/entry-templates"

describe("barrel exports", () => {
  it("espone simboli principali dai barrel", () => {
    expect(LoginFormIndex.LoginForm).toBeTypeOf("function")
    expect(NotificationsIndex.NotificationsPopover).toBeTypeOf("function")
    expect(ContentDeleteDialogIndex.ContentDeleteDialog).toBeTypeOf("function")
    expect(ContentToolbarIndex.ContentToolbar).toBeTypeOf("function")
    expect(ContentToolbarIndex.DEFAULT_ENABLED_TOOLS).toBeDefined()
    expect(ContentTransferIndex.ImportWizardDialog).toBeTypeOf("function")
    expect(EntryTemplatesIndex.useEntryTemplates).toBeTypeOf("function")
expect(EntryTemplatesIndex.useEntryTemplateEditorRoute).toBeTypeOf("function")
  })
})
