// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/** Public barrel for the field rendering system: display/edit entry points, shared types, and the field registry. */

export { FieldDisplay } from "./FieldDisplay"
export { FieldEdit } from "./FieldEdit"
export { MultiRelationSkeleton } from "./edit/relation/relation-multi"
export { FieldLabelRow } from "./field-label-row"
export { RequiredMark } from "./required-mark"
export { LocaleBadge, MissingTranslationNote } from "./localization-marks"
export { errorsUnder } from "./sub-field-errors"
export {
  getDisplayComponent,
  getEditComponent,
} from "./registry"
export { PendingValuesContext, usePendingValues } from "./hooks/use-pending-values"
export { untouchedValue } from "./untouched-value"
export { BranchEditorForm } from "./edit/repeater/repeater-branch-item"
export type { DateExpressionBranch } from "./types"
