import { useTranslation } from "react-i18next"
import { MAX_TABLE_WIDGET_PAGE_SIZE, type DataTableWidgetConfig } from "@beechcms/core"
import { DataTableWidget } from "../../components/widgets/data-table-widget"
import type { DashboardWidgetProps } from "../widget-definition"
import {
  SeedSelect,
  BranchAliasSelect,
  NumberField,
  VariantSelect,
} from "../../builder/config-fields"
import { ColumnsField } from "../../builder/columns-field"
import { FiltersEditor } from "../../builder/filters-editor"
import { changeWidgetSeed } from "../../lib/change-widget-seed"

export function DataTableAdapter({ instance, config }: DashboardWidgetProps<DataTableWidgetConfig>) {
  return <DataTableWidget config={config} title={instance.title} />
}

const ORDER_DIRECTION_OPTIONS = [
  { value: "ASC", labelKey: "dashboard.builder.config.variants.asc" },
  { value: "DESC", labelKey: "dashboard.builder.config.variants.desc" },
]

export function DataTableConfigPanel({
  config,
  onChange,
}: {
  config: DataTableWidgetConfig
  onChange: (next: DataTableWidgetConfig) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-3">
      <SeedSelect value={config.seedSlug} onChange={(seedSlug) => onChange(changeWidgetSeed(config, seedSlug))} />
      {config.seedSlug && (
        <ColumnsField
          seedSlug={config.seedSlug}
          value={config.columns}
          onChange={(columns) => onChange({ ...config, columns })}
        />
      )}
      <NumberField
        label={t("dashboard.builder.config.pageSize")}
        value={config.pageSize}
        onChange={(pageSize) => onChange({ ...config, pageSize })}
        min={1}
        max={MAX_TABLE_WIDGET_PAGE_SIZE}
      />
      <BranchAliasSelect
        seedSlug={config.seedSlug}
        value={config.orderByColumn}
        onChange={(orderByColumn) => onChange({ ...config, orderByColumn })}
        label={t("dashboard.builder.config.orderBy.column")}
        role="sort"
      />
      <VariantSelect
        label={t("dashboard.builder.config.orderDirection")}
        value={config.orderDirection ?? "ASC"}
        options={ORDER_DIRECTION_OPTIONS}
        onChange={(orderDirection) => onChange({ ...config, orderDirection: orderDirection as "ASC" | "DESC" })}
      />
      {config.seedSlug && (
        <FiltersEditor
          seedSlug={config.seedSlug}
          value={config.filters}
          onChange={(filters) => onChange({ ...config, filters })}
        />
      )}
    </div>
  )
}
