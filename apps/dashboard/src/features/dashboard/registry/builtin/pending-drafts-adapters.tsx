import { useTranslation } from "react-i18next"
import type { PendingDraftsWidgetConfig } from "@beechcms/core"
import { PendingDraftsWidget } from "../../components/widgets"
import type { DashboardWidgetProps } from "../widget-definition"
import { SeedSelect, VariantSelect } from "../../builder/config-fields"
import { changeWidgetSeed } from "../../lib/change-widget-seed"

export function PendingDraftsAdapter({ instance, config }: DashboardWidgetProps<PendingDraftsWidgetConfig>) {
  return <PendingDraftsWidget seedSlug={config.seedSlug} variant={config.variant} title={instance.title} />
}

const PENDING_DRAFTS_VARIANT_OPTIONS = [
  { value: "counter", labelKey: "dashboard.builder.config.variants.counter" },
  { value: "list", labelKey: "dashboard.builder.config.variants.list" },
]

export function PendingDraftsConfigPanel({
  config,
  onChange,
}: {
  config: PendingDraftsWidgetConfig
  onChange: (next: PendingDraftsWidgetConfig) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      <SeedSelect value={config.seedSlug} onChange={(seedSlug) => onChange(changeWidgetSeed(config, seedSlug))} />
      <VariantSelect
        label={t("dashboard.builder.config.variant")}
        value={config.variant ?? "list"}
        options={PENDING_DRAFTS_VARIANT_OPTIONS}
        onChange={(variant) => onChange({ ...config, variant: variant as "counter" | "list" })}
      />
    </div>
  )
}
