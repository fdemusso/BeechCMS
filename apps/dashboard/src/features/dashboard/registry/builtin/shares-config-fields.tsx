// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import { MAX_PIE_WIDGET_SLICES, type DistributionFormula, type PercentageBarWidgetConfig } from "@beechcms/core"
import { SeedSelect, BranchAliasSelect, WindowSelect, NumberField, FormulaEditor } from "../../builder/config-fields"
import { FiltersEditor } from "../../builder/filters-editor"
import { DEFAULT_SLICE_LIMIT } from "../../lib/donut-slices"
import { changeWidgetSeed } from "../../lib/change-widget-seed"

/** An average or a maximum does not split into parts of a whole. */
const SLICE_OPS = ["count", "sum"] as const

/** The settings shared by the widgets that show parts of a whole. */
export function SharesConfigFields<T extends PercentageBarWidgetConfig>({ config, onChange }: { config: T; onChange: (next: T) => void }) {
  const { t } = useTranslation()
  return (
    <>
      <SeedSelect value={config.seedSlug} onChange={(seedSlug) => onChange(changeWidgetSeed(config, seedSlug))} />
      <BranchAliasSelect
        seedSlug={config.seedSlug}
        value={config.column}
        onChange={(column) => onChange({ ...config, column })}
        role="group"
      />
      <FormulaEditor
        seedSlug={config.seedSlug}
        value={config.formula}
        ops={SLICE_OPS}
        onChange={(formula) => onChange({ ...config, formula: formula as DistributionFormula | undefined })}
      />
      <WindowSelect value={config.window} onChange={(window) => onChange({ ...config, window })} />
      <FiltersEditor seedSlug={config.seedSlug} value={config.filters} onChange={(filters) => onChange({ ...config, filters })} />
      <NumberField
        label={t("dashboard.builder.config.limit")}
        value={config.limit}
        onChange={(limit) => onChange({ ...config, limit })}
        placeholder={String(DEFAULT_SLICE_LIMIT)}
        min={1}
        max={MAX_PIE_WIDGET_SLICES}
      />
    </>
  )
}
