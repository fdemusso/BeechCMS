import { useTranslation } from "react-i18next"
import type { PieChartWidgetConfig } from "@beechcms/core"
import { PieChartWidget } from "../../components/widgets/pie-chart-widget"
import type { DashboardWidgetProps } from "../widget-definition"
import { SwitchField } from "../../builder/config-fields"
import { SharesConfigFields } from "./shares-config-fields"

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
      <SharesConfigFields config={config} onChange={onChange} />
      <SwitchField
        label={t("dashboard.builder.config.donut")}
        checked={config.donut ?? true}
        onChange={(donut) => onChange({ ...config, donut })}
      />
      <SwitchField
        label={t("dashboard.builder.config.half")}
        checked={config.half ?? false}
        onChange={(half) => onChange({ ...config, half })}
      />
    </div>
  )
}
