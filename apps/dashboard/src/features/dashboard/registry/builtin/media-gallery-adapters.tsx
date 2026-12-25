import { useTranslation } from "react-i18next"
import type { MediaGalleryWidgetConfig } from "@beechcms/core"
import { MediaGalleryWidget } from "../../components/widgets"
import type { DashboardWidgetProps } from "../widget-definition"
import { SeedSelect, VariantSelect } from "../../builder/config-fields"
import { changeWidgetSeed } from "../../lib/change-widget-seed"

export function MediaGalleryAdapter({ config }: DashboardWidgetProps<MediaGalleryWidgetConfig>) {
  return <MediaGalleryWidget seedSlug={config.seedSlug} variant={config.variant} />
}

const MEDIA_GALLERY_VARIANT_OPTIONS = [
  { value: "grid", labelKey: "dashboard.builder.config.variants.grid" },
  { value: "unused", labelKey: "dashboard.builder.config.variants.unused" },
]

export function MediaGalleryConfigPanel({
  config,
  onChange,
}: {
  config: MediaGalleryWidgetConfig
  onChange: (next: MediaGalleryWidgetConfig) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      <SeedSelect value={config.seedSlug} onChange={(seedSlug) => onChange(changeWidgetSeed(config, seedSlug))} />
      <VariantSelect
        label={t("dashboard.builder.config.variant")}
        value={config.variant ?? "grid"}
        options={MEDIA_GALLERY_VARIANT_OPTIONS}
        onChange={(variant) => onChange({ ...config, variant: variant as "grid" | "unused" })}
      />
    </div>
  )
}
