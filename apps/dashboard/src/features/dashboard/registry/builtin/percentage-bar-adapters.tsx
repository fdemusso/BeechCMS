// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import type { PercentageBarWidgetConfig } from "@beechcms/core"
import { PercentageBarWidget } from "../../components/widgets/percentage-bar-widget"
import type { DashboardWidgetProps } from "../widget-definition"
import { SharesConfigFields } from "./shares-config-fields"

export function PercentageBarAdapter({ instance, config }: DashboardWidgetProps<PercentageBarWidgetConfig>) {
  const { t } = useTranslation()
  return <PercentageBarWidget config={config} title={instance.title || t("dashboard.widgetRegistry.widgets.percentageBar.label")} />
}

export function PercentageBarConfigPanel({
  config,
  onChange,
}: {
  config: PercentageBarWidgetConfig
  onChange: (next: PercentageBarWidgetConfig) => void
}) {
  return (
    <div className="space-y-3">
      <SharesConfigFields config={config} onChange={onChange} />
    </div>
  )
}
