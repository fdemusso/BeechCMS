import { useTranslation } from "react-i18next"
import type { ChartFormula, ChartWidgetConfig, WidgetFormula } from "@beechcms/core"
import type { IconComponent } from '@/lib/icon-registry'
import { TimeseriesChartWidget } from "../../components/widgets/timeseries-chart-widget"
import type { TimeseriesChartKind } from "../../components/widgets/timeseries-chart-widget"
import type { DashboardWidgetProps } from "../widget-definition"
import {
  SeedSelect,
  FormulaEditor,
  WindowSelect,
  BranchAliasSelect,
  TextField,
} from "../../builder/config-fields"
import { changeWidgetSeed } from "../../lib/change-widget-seed"

export function makeTimeseriesChartAdapter(kind: TimeseriesChartKind, labelKey: string, icon: IconComponent) {
  return function TimeseriesChartAdapter({ instance, config }: DashboardWidgetProps<ChartWidgetConfig>) {
    const { t } = useTranslation()
    return <TimeseriesChartWidget config={config} kind={kind} title={instance.title || t(labelKey)} icon={icon} />
  }
}

const CHART_FORMULA_OPS: readonly WidgetFormula["op"][] = ["count", "sum", "avg"]

export function TimeseriesChartConfigPanel({
  config,
  onChange,
}: {
  config: ChartWidgetConfig
  onChange: (next: ChartWidgetConfig) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      <SeedSelect value={config.seedSlug} onChange={(seedSlug) => onChange(changeWidgetSeed(config, seedSlug))} />
      <FormulaEditor
        seedSlug={config.seedSlug}
        value={config.formula}
        onChange={(formula) => onChange({ ...config, formula: formula as ChartFormula | undefined })}
        ops={CHART_FORMULA_OPS}
      />
      <WindowSelect value={config.window ?? "month"} onChange={(window) => onChange({ ...config, window })} />
      <BranchAliasSelect
        seedSlug={config.seedSlug}
        value={config.groupColumn}
        onChange={(groupColumn) => onChange({ ...config, groupColumn })}
        label={t("dashboard.builder.config.group.column")}
        role="date"
      />
      <TextField
        label={t("dashboard.builder.config.color")}
        value={config.color}
        onChange={(color) => onChange({ ...config, color: color || undefined })}
        // design-ok: example value shown in the colour field, not a styled colour
        placeholder="#3b82f6"
      />
    </div>
  )
}
