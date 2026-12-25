// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { ReactNode } from "react"
import { Trans, useTranslation } from "react-i18next"
import { checkWidgetConfig, type DashboardWidgetInstance } from "@beechcms/core"
import { useSchema } from "@/features/shared"
import { getWidgetDefinition, isWidgetDisabled } from "../registry/widget-registry"
import { WidgetErrorBoundary } from "../components/widget-error-boundary"
import { WidgetConfigError } from "../components/widget-config-error"

export interface DashboardWidgetHostProps {
  instance: DashboardWidgetInstance
}

/** A built-in renders only when its contract check passes; apart so custom widgets need no schema. */
function BuiltinWidgetGate({
  instance,
  title,
  children,
}: Readonly<{ instance: DashboardWidgetInstance; title: string; children: ReactNode }>) {
  const { data: seeds } = useSchema()
  const issues = checkWidgetConfig(instance, seeds ?? null)
  if (issues.length > 0) return <WidgetConfigError title={title} issues={issues} />
  return children
}

/** Resolves a widget instance to its definition, validates `config`, and
 *  wraps rendering in an error boundary. Unknown types render a placeholder
 *  instead of crashing or disappearing (config drift must not blank a
 *  dashboard). */
export function DashboardWidgetHost({ instance }: DashboardWidgetHostProps) {
  const { t } = useTranslation()
  const definition = getWidgetDefinition(instance.type)

  if (isWidgetDisabled(instance.type)) {
    return (
      <div className="flex h-full min-h-[80px] items-center justify-center rounded-lg border-2 border-dashed border-muted p-4">
        <p className="text-sm text-muted-foreground">
          {t("dashboard.widgetRegistry.disabled")}
        </p>
      </div>
    )
  }

  if (!definition) {
    return (
      <div className="flex h-full min-h-[80px] items-center justify-center rounded-lg border-2 border-dashed border-muted p-4">
        <p className="text-sm text-muted-foreground">
          <Trans
            i18nKey="dashboard.widgetRegistry.unknown.sentence"
            values={{ type: instance.type }}
            tOptions={{ interpolation: { escapeValue: true } }}
            shouldUnescape
            components={{ code: <span className="font-mono font-medium" /> }}
          />
        </p>
      </div>
    )
  }

  const title = instance.title || t(definition.labelKey)
  const parsed = definition.configSchema.safeParse(instance.config)
  const Widget = definition.component
  const widget = parsed.success ? (
    <WidgetErrorBoundary widgetId={instance.id}>
      <Widget instance={instance} config={parsed.data} />
    </WidgetErrorBoundary>
  ) : (
    <WidgetConfigError title={title} issues={[]} />
  )

  if (!instance.type.startsWith("core/")) return widget
  return (
    <BuiltinWidgetGate instance={instance} title={title}>
      {widget}
    </BuiltinWidgetGate>
  )
}
