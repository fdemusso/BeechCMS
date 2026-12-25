import { useTranslation } from "react-i18next"
import type { SiteStatusWidgetConfig } from "@beechcms/core"
import { SiteStatusWidget } from "../../components/widgets"
import type { DashboardWidgetProps } from "../widget-definition"
import { VariantSelect } from "../../builder/config-fields"

export function SiteStatusAdapter({ config }: DashboardWidgetProps<SiteStatusWidgetConfig>) {
  return <SiteStatusWidget variant={config.variant} />
}

const SITE_STATUS_VARIANT_OPTIONS = [
  { value: "badge", labelKey: "dashboard.builder.config.variants.badge" },
  { value: "pill-row", labelKey: "dashboard.builder.config.variants.pillRow" },
]

export function SiteStatusConfigPanel({
  config,
  onChange,
}: {
  config: SiteStatusWidgetConfig
  onChange: (next: SiteStatusWidgetConfig) => void
}) {
  const { t } = useTranslation()
  return (
    <VariantSelect
      label={t("dashboard.builder.config.variant")}
      value={config.variant ?? "badge"}
      options={SITE_STATUS_VARIANT_OPTIONS}
      onChange={(variant) => onChange({ ...config, variant: variant as "badge" | "pill-row" })}
    />
  )
}
