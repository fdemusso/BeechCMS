// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

import type { TFunction } from 'i18next'
import type { DashboardLayout, WidgetConfigIssue } from '@beechcms/core'
import { widgetIssueText } from '../lib/widget-config-messages'
import { getWidgetDefinition } from '../registry/widget-registry'

/** Names the first broken widget and its reason, and counts the others. `issues` is never empty. */
export function invalidWidgetsText(layout: DashboardLayout, issues: readonly WidgetConfigIssue[], t: TFunction): string {
  const first = issues[0]
  const widget = layout.pages
    .flatMap((page) => page.sections.flatMap((section) => section.columns.flatMap((column) => column.widgets)))
    .find((candidate) => candidate.id === first.widgetId)
  const definition = getWidgetDefinition(first.widgetType)
  const message = t('dashboard.builder.save.invalidWidget', {
    title: widget?.title || (definition ? t(definition.labelKey) : first.widgetType),
    reason: widgetIssueText(first, t),
  })
  const others = new Set(issues.map((issue) => issue.widgetId)).size - 1
  return others > 0 ? `${message} ${t('dashboard.builder.save.moreWidgets', { count: others })}` : message
}
