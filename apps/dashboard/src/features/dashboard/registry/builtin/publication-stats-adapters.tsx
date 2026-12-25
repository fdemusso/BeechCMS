import { useTranslation } from "react-i18next"
import type { PublicationStatsWidgetConfig } from "@beechcms/core"
import { PublicationStatsWidget } from "../../components/widgets"
import type { DashboardWidgetProps } from "../widget-definition"
import { VariantSelect } from "../../builder/config-fields"

export function PublicationStatsAdapter({ config }: DashboardWidgetProps<PublicationStatsWidgetConfig>) {
  return <PublicationStatsWidget variant={config.variant} />
}

const PUBLICATION_STATS_VARIANT_OPTIONS = [
  { value: "trio", labelKey: "dashboard.builder.config.variants.trio" },
  { value: "single", labelKey: "dashboard.builder.config.variants.single" },
]

export function PublicationStatsConfigPanel({
  config,
  onChange,
}: {
  config: PublicationStatsWidgetConfig
  onChange: (next: PublicationStatsWidgetConfig) => void
}) {
  const { t } = useTranslation()
  return (
    <VariantSelect
      label={t("dashboard.builder.config.variant")}
      value={config.variant ?? "single"}
      options={PUBLICATION_STATS_VARIANT_OPTIONS}
      onChange={(variant) => onChange({ ...config, variant: variant as "trio" | "single" })}
    />
  )
}
