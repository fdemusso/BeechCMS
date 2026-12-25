import { useTranslation } from "react-i18next"
import type { ActivityFeedWidgetConfig } from "@beechcms/core"
import { ActivityFeedWidget } from "../../components/widgets"
import type { DashboardWidgetProps } from "../widget-definition"
import { SeedSelect, VariantSelect, NumberField } from "../../builder/config-fields"
import { changeWidgetSeed } from "../../lib/change-widget-seed"

export function ActivityFeedAdapter({ instance, config }: DashboardWidgetProps<ActivityFeedWidgetConfig>) {
  return <ActivityFeedWidget seedSlug={config.seedSlug} variant={config.variant} limit={config.limit} title={instance.title} />
}

const ACTIVITY_FEED_VARIANT_OPTIONS = [
  { value: "feed", labelKey: "dashboard.builder.config.variants.feed" },
  { value: "compact", labelKey: "dashboard.builder.config.variants.compact" },
]

export function ActivityFeedConfigPanel({
  config,
  onChange,
}: {
  config: ActivityFeedWidgetConfig
  onChange: (next: ActivityFeedWidgetConfig) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      <SeedSelect value={config.seedSlug} onChange={(seedSlug) => onChange(changeWidgetSeed(config, seedSlug))} />
      <VariantSelect
        label={t("dashboard.builder.config.variant")}
        value={config.variant ?? "feed"}
        options={ACTIVITY_FEED_VARIANT_OPTIONS}
        onChange={(variant) => onChange({ ...config, variant: variant as "feed" | "compact" })}
      />
      <NumberField
        label={t("dashboard.builder.config.limit")}
        value={config.limit}
        onChange={(limit) => onChange({ ...config, limit })}
        min={1}
      />
    </div>
  )
}
