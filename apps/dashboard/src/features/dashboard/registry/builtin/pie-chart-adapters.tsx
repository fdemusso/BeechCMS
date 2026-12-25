import { useTranslation } from "react-i18next"
import { MAX_PIE_WIDGET_SLICES, type PieChartWidgetConfig } from "@beechcms/core"
import { PieChartWidget } from "../../components/widgets/pie-chart-widget"
import type { DashboardWidgetProps } from "../widget-definition"
import {
  SeedSelect,
  BranchAliasSelect,
  WindowSelect,
  SwitchField,
  NumberField,
} from "../../builder/config-fields"
import { changeWidgetSeed } from "../../lib/change-widget-seed"

export function PieChartAdapter({ instance, config }: DashboardWidgetProps<PieChartWidgetConfig>) {
  const { t } = useTranslation()
  return <PieChartWidget config={config} title={instance.title || t("dashboard.widgetRegistry.widgets.pieChart.label")} />
}

export function PieChartConfigPanel({
  config,
  onChange,
}: {
  config: PieChartWidgetConfig
  onChange: (next: PieChartWidgetConfig) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      <SeedSelect value={config.seedSlug} onChange={(seedSlug) => onChange(changeWidgetSeed(config, seedSlug))} />
      <BranchAliasSelect
        seedSlug={config.seedSlug}
        value={config.column}
        onChange={(column) => onChange({ ...config, column })}
        role="group"
      />
      <WindowSelect value={config.window} onChange={(window) => onChange({ ...config, window })} />
      <SwitchField
        label={t("dashboard.builder.config.donut")}
        checked={config.donut ?? false}
        onChange={(donut) => onChange({ ...config, donut })}
      />
      <NumberField
        label={t("dashboard.builder.config.limit")}
        value={config.limit}
        onChange={(limit) => onChange({ ...config, limit })}
        min={1}
        max={MAX_PIE_WIDGET_SLICES}
      />
    </div>
  )
}
