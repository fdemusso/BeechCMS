// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/**
 * Public API of the content-toolbar slice.
 *
 * Internal helpers in `shared.ts`, `toolbar-hooks/`, and
 * `toolbar-components/` are intentionally NOT re-exported here.
 * If an external caller needs one of them, expose it explicitly
 * after reviewing the dependency.
 */
export { ContentToolbar } from "./content-toolbar"
export { useContentToolbar } from "./use-content-toolbar"
export type { ContentToolbarProps, NewEntryTemplateItem, NewEntryTemplateMenu } from "./types"
export type { ConditionalRuleEditRequest } from "./toolbar-hooks/use-conditional-formats"
export type {
  UserViewInstance,
  ToolbarFiltersState,
  ToolbarFilterGroup,
  ToolbarFilterCondition,
  ToolbarTool,
  FilterGroupType,
  FilterOperator,
} from "./shared"
export { DEFAULT_ENABLED_TOOLS, DEFAULT_VIEW_SETTINGS, buildConditionalRule, buildFilterableColumns, defaultOperatorForType, generateConditionId, getGroupableColumns, isFormattableColumn } from "./shared"
export type { FilterableColumn } from "./shared"
export { VIEW_TYPE_CATALOGUE } from "./toolbar-components/view-type-catalogue"
export { ViewSwitcher } from "./toolbar-components/view-switcher"
export { ToolbarStrip } from "./toolbar-components/toolbar-strip"
export { SearchBar } from "./toolbar-components/search-bar"
export { useToolbarSearch } from "./toolbar-hooks/use-toolbar-search"
