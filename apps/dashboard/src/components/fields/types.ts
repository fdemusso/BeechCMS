// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { Branch, LocaleConfig } from "@beechcms/core"

/** Dashboard-only branch of the seed-builder meta-seed: a single-value select over a plain vocabulary. Never persisted. */
export type MetaSelectBranch = Branch & { selectOptions?: readonly string[] }

/** Dashboard-only flag the entry dialog's template mode sets on date branches: the field also takes a typed date expression. Never persisted. */
export type DateExpressionBranch = Branch & { readonly acceptsDateExpression?: boolean }

/** Props condivise per i componenti di sola lettura (display) */
export interface FieldDisplayProps {
  readonly branch: Branch
  readonly value: unknown
  /** Opzioni di visualizzazione (es. troncamento in tabella) */
  readonly options?: {
    readonly maxLength?: number
    readonly compact?: boolean
  }
}

/** The content language the sub-fields of a composite show and edit. */
export interface FieldLocalization {
  readonly config: LocaleConfig
  readonly activeLocale: string
}

/** Props condivise per i componenti di edit */
export interface FieldEditProps {
  readonly branch: Branch
  readonly value: unknown
  readonly onChange: (value: unknown) => void
  readonly disabled?: boolean
  readonly readOnly?: boolean
  /**
   * Validation messages of this field's sub-fields, keyed by the API path relative to the field:
   * `alt` for a group sub-field, `[0].image` for a repeater row. Only composite renderers read it.
   */
  readonly errors?: Readonly<Record<string, string>>
  /** Present when the seed has localized content. Like `errors`, only composite renderers read it. */
  readonly localization?: FieldLocalization
}
