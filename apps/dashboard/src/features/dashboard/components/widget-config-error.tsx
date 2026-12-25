// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import { useTranslation } from "react-i18next"
import type { WidgetConfigIssue } from "@beechcms/core"
import { AlertTriangle } from "@/components/icons"
import { widgetConfigStatus, widgetIssueText } from "../lib/widget-config-messages"

const MAX_SHOWN_REASONS = 3

export interface WidgetConfigErrorProps {
  title: string
  issues: readonly WidgetConfigIssue[]
}

/** Stands where a widget would be when its options are wrong: a made-up number is never shown instead. */
export function WidgetConfigError({ title, issues }: Readonly<WidgetConfigErrorProps>) {
  const { t } = useTranslation()
  const needsSetup = widgetConfigStatus(issues) === "needs-setup"
  const hiddenCount = issues.length - MAX_SHOWN_REASONS

  return (
    <div
      role="alert"
      className="flex h-full min-h-24 w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-status-warning/60 p-4 text-center"
    >
      <AlertTriangle className="size-4 text-status-warning" />
      <p className="text-sm font-medium">{title}</p>
      <p className="text-sm text-muted-foreground">
        {t(needsSetup ? "dashboard.builder.widget.needsSetup" : "dashboard.widgetConfig.invalid")}
      </p>
      {issues.length > 0 && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {issues.slice(0, MAX_SHOWN_REASONS).map((issue) => (
            <li key={issue.message}>{widgetIssueText(issue, t)}</li>
          ))}
        </ul>
      )}
      {hiddenCount > 0 && (
        <p className="text-xs text-muted-foreground">{t("dashboard.widgetConfig.andMore", { count: hiddenCount })}</p>
      )}
    </div>
  )
}
