// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public API of the entry-templates slice: the entry templates of a content type, as the "New" menu uses and manages them.
 * Imports no other feature slice. Pages compose it with the toolbar and the entry dialog.
 * Not Seed Builder seed templates.
 */
export {
  ENTRY_TEMPLATES_QUERY_KEY,
  useEntryTemplates,
  useApplyEntryTemplate,
  useEntryTemplate,
  useSaveEntryTemplate,
  useDeleteEntryTemplate,
} from "./hooks/use-entry-templates"
export type { EntryTemplateSaveResult, SaveEntryTemplateInput } from "./hooks/use-entry-templates"
export {
  ENTRY_TEMPLATE_EDITOR_PATH,
  NEW_ENTRY_TEMPLATE_ID,
  useEntryTemplateEditorRoute,
} from "./hooks/use-entry-template-editor-route"
