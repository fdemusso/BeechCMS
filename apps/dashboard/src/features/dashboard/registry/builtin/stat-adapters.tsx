import type { ComponentType } from "react"
import { formatDecimal } from "@/lib/locale"
import { useTranslation } from "react-i18next"
import type { StatWidgetConfig } from "@beechcms/core"
import { resolveIcon, type IconComponent } from "@/lib/icon-registry"
import { NumberCard } from "../../components/number-card"
import { StatWidget } from "../../components/widgets/stat-widget"
import { useDashboardStats, useCloudflareStats } from "../../hooks/use-dashboard-stats"
import type { DashboardWidgetProps } from "../widget-definition"
import {
  SeedSelect,
  FormulaEditor,
  WindowSelect,
  VariantSelect,
  SwitchField,
  TextField,
  NumberField,
  IconField,
} from "../../builder/config-fields"
import { FiltersEditor } from "../../builder/filters-editor"
import { changeWidgetSeed } from "../../lib/change-widget-seed"

const TREND_STYLE_OPTIONS = [
  { value: "line", labelKey: "dashboard.builder.config.variants.line" },
  { value: "bar", labelKey: "dashboard.builder.config.variants.bars" },
  { value: "none", labelKey: "dashboard.builder.config.variants.changeOnly" },
]
const MAX_AFFIX_LENGTH = 12

interface SiteStatProps {
  title?: string
  icon?: IconComponent
}

function TotalStat({ title, icon }: SiteStatProps) {
  const { t } = useTranslation()
  const { data, isLoading } = useDashboardStats()
  const month = data?.month ?? 0
  return (
    <NumberCard
      icon={icon}
      title={title || t("dashboard.widgets.stat.total.title")}
      value={data ? formatDecimal(data.total) : null}
      isLoading={isLoading}
      caption={month > 0 ? t("dashboard.widgets.stat.total.month", { count: month }) : t("dashboard.widgets.stat.total.description")}
    />
  )
}

function VisitorsStat({ title, icon }: SiteStatProps) {
  const { t } = useTranslation()
  const { data, isLoading } = useCloudflareStats()
  return (
    <NumberCard
      icon={icon}
      title={title || t("dashboard.widgets.stat.visitors.title")}
      value={data ? formatDecimal(data.visitors.value) : null}
      isLoading={isLoading}
      caption={t("dashboard.widgets.stat.visitors.description")}
    />
  )
}

function TrafficStat({ title, icon }: SiteStatProps) {
  const { t } = useTranslation()
  const { data, isLoading } = useCloudflareStats()
  return (
    <NumberCard
      icon={icon}
      title={title || t("dashboard.widgets.stat.traffic.title")}
      value={data ? `${formatDecimal(data.bandwidth.value)} ${data.bandwidth.unit}` : null}
      isLoading={isLoading}
      caption={t("dashboard.widgets.stat.traffic.description")}
    />
  )
}

function StorageStat({ title, icon }: SiteStatProps) {
  const { t } = useTranslation()
  const { data, isLoading } = useCloudflareStats()
  const storage = data?.storage
  return (
    <NumberCard
      icon={icon}
      title={title || t("dashboard.widgets.storage.title")}
      value={storage ? `${formatDecimal(storage.used)} ${storage.unit}` : null}
      isLoading={isLoading}
      caption={storage && t("dashboard.widgets.stat.storage.description", { percentage: storage.percentage, total: Math.round(storage.limit / 1024) })}
      progress={storage?.percentage}
    />
  )
}

/** The site-wide numbers, shown while no content type is set. */
const SITE_STATS: Record<NonNullable<StatWidgetConfig["statKey"]>, ComponentType<SiteStatProps>> = {
  total: TotalStat,
  visitors: VisitorsStat,
  traffic: TrafficStat,
  storage: StorageStat,
}

export function StatWidgetAdapter({ instance, config }: DashboardWidgetProps<StatWidgetConfig>) {
  if (!config.seedSlug) {
    const SiteStat = SITE_STATS[config.statKey ?? "total"]
    return <SiteStat title={instance.title} icon={config.icon && resolveIcon(config.icon)} />
  }
  return <StatWidget config={{ ...config, seedSlug: config.seedSlug, label: instance.title || config.label }} />
}

const STAT_KEY_OPTIONS = [
  { value: "total", labelKey: "dashboard.widgets.stat.total.title" },
  { value: "visitors", labelKey: "dashboard.widgets.stat.visitors.title" },
  { value: "traffic", labelKey: "dashboard.widgets.stat.traffic.title" },
  { value: "storage", labelKey: "dashboard.widgets.storage.title" },
]

export function StatConfigPanel({ config, onChange }: { config: StatWidgetConfig; onChange: (next: StatWidgetConfig) => void }) {
  const { t } = useTranslation()
  const showTrend = config.showTrend ?? true
  return (
    <div className="space-y-3">
      <SeedSelect value={config.seedSlug} onChange={(seedSlug) => onChange(changeWidgetSeed(config, seedSlug))} />
      {config.seedSlug ? (
        <>
          <FormulaEditor
            seedSlug={config.seedSlug}
            value={config.formula}
            onChange={(formula) => onChange({ ...config, formula })}
          />
          <WindowSelect value={config.window ?? "month"} onChange={(window) => onChange({ ...config, window })} />
          <FiltersEditor
            seedSlug={config.seedSlug}
            value={config.filters}
            onChange={(filters) => onChange({ ...config, filters })}
          />
          <SwitchField
            label={t("dashboard.builder.config.showTrend")}
            checked={showTrend}
            onChange={(showTrend) => onChange({ ...config, showTrend })}
          />
          {showTrend && (
            <>
              <VariantSelect
                label={t("dashboard.builder.config.trendStyle")}
                value={config.trendStyle ?? "line"}
                options={TREND_STYLE_OPTIONS}
                onChange={(trendStyle) => onChange({ ...config, trendStyle: trendStyle as StatWidgetConfig["trendStyle"] })}
              />
              <SwitchField
                label={t("dashboard.builder.config.lowerIsBetter")}
                checked={config.lowerIsBetter ?? false}
                onChange={(lowerIsBetter) => onChange({ ...config, lowerIsBetter })}
              />
            </>
          )}
          <div className="grid grid-cols-2 gap-2">
            <TextField
              label={t("dashboard.builder.config.prefix")}
              value={config.prefix}
              maxLength={MAX_AFFIX_LENGTH}
              placeholder="€"
              onChange={(prefix) => onChange({ ...config, prefix: prefix || undefined })}
            />
            <TextField
              label={t("dashboard.builder.config.suffix")}
              value={config.suffix}
              maxLength={MAX_AFFIX_LENGTH}
              placeholder="%"
              onChange={(suffix) => onChange({ ...config, suffix: suffix || undefined })}
            />
          </div>
          <NumberField
            label={t("dashboard.builder.config.target")}
            value={config.target}
            onChange={(target) => onChange({ ...config, target })}
            min={0}
          />
        </>
      ) : (
        <VariantSelect
          label={t("dashboard.builder.config.statKey")}
          value={config.statKey ?? "total"}
          options={STAT_KEY_OPTIONS}
          onChange={(statKey) => onChange({ ...config, statKey: statKey as StatWidgetConfig["statKey"] })}
        />
      )}
      <IconField
        label={t("dashboard.builder.config.icon")}
        value={config.icon}
        onChange={(icon) => onChange({ ...config, icon: icon as StatWidgetConfig["icon"] })}
      />
    </div>
  )
}
