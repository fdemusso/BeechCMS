import { useTranslation } from "react-i18next"
import type { SetupChecklistWidgetConfig } from "@beechcms/core"
import { SetupChecklistWidget } from "../../components/widgets"
import type { DashboardWidgetProps } from "../widget-definition"
import { VariantSelect } from "../../builder/config-fields"

export function SetupChecklistAdapter({ config }: DashboardWidgetProps<SetupChecklistWidgetConfig>) {
  return <SetupChecklistWidget variant={config.variant} />
}

const SETUP_CHECKLIST_VARIANT_OPTIONS = [
  { value: "full", labelKey: "dashboard.builder.config.variants.full" },
  { value: "compact", labelKey: "dashboard.builder.config.variants.compact" },
]

export function SetupChecklistConfigPanel({
  config,
  onChange,
}: {
  config: SetupChecklistWidgetConfig
  onChange: (next: SetupChecklistWidgetConfig) => void
}) {
  const { t } = useTranslation()
  return (
    <VariantSelect
      label={t("dashboard.builder.config.variant")}
      value={config.variant ?? "full"}
      options={SETUP_CHECKLIST_VARIANT_OPTIONS}
      onChange={(variant) => onChange({ ...config, variant: variant as "full" | "compact" })}
    />
  )
}
