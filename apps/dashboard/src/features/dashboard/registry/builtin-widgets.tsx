// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

// This module's only purpose is the `registerWidget()` side effects below;
// the per-widget adapter components are imported from the ./builtin module.
/* eslint-disable react-refresh/only-export-components */

import {
  activityFeedWidgetConfigSchema,
  chartWidgetConfigSchema,
  dataTableWidgetConfigSchema,
  emptyWidgetConfigSchema,
  mediaGalleryWidgetConfigSchema,
  pendingDraftsWidgetConfigSchema,
  percentageBarWidgetConfigSchema,
  pieChartWidgetConfigSchema,
  publicationStatsWidgetConfigSchema,
  quickDraftWidgetConfigSchema,
  recentContentWidgetConfigSchema,
  setupChecklistWidgetConfigSchema,
  siteStatusWidgetConfigSchema,
  statWidgetConfigSchema,
  storageWidgetConfigSchema,
  textWidgetConfigSchema,
  type ActivityFeedWidgetConfig,
  type ChartWidgetConfig,
  type DataTableWidgetConfig,
  type EmptyWidgetConfig,
  type MediaGalleryWidgetConfig,
  type PendingDraftsWidgetConfig,
  type PercentageBarWidgetConfig,
  type PieChartWidgetConfig,
  type PublicationStatsWidgetConfig,
  type QuickDraftWidgetConfig,
  type RecentContentWidgetConfig,
  type SetupChecklistWidgetConfig,
  type SiteStatusWidgetConfig,
  type StatWidgetConfig,
  type StorageWidgetConfig,
  type TextWidgetConfig,
} from "@beechcms/core"
import { ChartLine as LineChart, ChartBar as BarChart3, Chart as AreaChart } from '@/components/icons'

import { registerWidget } from "./widget-registry"

import { StatWidgetAdapter, StatConfigPanel } from "./builtin/stat-adapters"

import {
  makeTimeseriesChartAdapter,
  TimeseriesChartConfigPanel,
} from "./builtin/timeseries-chart-adapters"

import { PieChartAdapter, PieChartConfigPanel } from "./builtin/pie-chart-adapters"

import { PercentageBarAdapter, PercentageBarConfigPanel } from "./builtin/percentage-bar-adapters"

import { DataTableAdapter, DataTableConfigPanel } from "./builtin/data-table-adapters"

import { TextAdapter, TextConfigPanel } from "./builtin/text-adapters"

import { RecentActivityAdapter } from "./builtin/recent-activity-adapter"
import { SystemHealthAdapter } from "./builtin/system-health-adapter"
import { ContentPulseAdapter } from "./builtin/content-pulse-adapter"
import { AIInsightsAdapter } from "./builtin/ai-insights-adapter"
import { QuickActionsAdapter } from "./builtin/quick-actions-adapter"

import { RecentContentAdapter, RecentContentConfigPanel } from "./builtin/recent-content-adapters"

import { QuickDraftAdapter, QuickDraftConfigPanel } from "./builtin/quick-draft-adapters"

import { PendingDraftsAdapter, PendingDraftsConfigPanel } from "./builtin/pending-drafts-adapters"

import {
  PublicationStatsAdapter,
  PublicationStatsConfigPanel,
} from "./builtin/publication-stats-adapters"

import { SiteStatusAdapter, SiteStatusConfigPanel } from "./builtin/site-status-adapters"

import { StorageAdapter, StorageConfigPanel } from "./builtin/storage-adapters"

import { MediaGalleryAdapter, MediaGalleryConfigPanel } from "./builtin/media-gallery-adapters"

import { ActivityFeedAdapter, ActivityFeedConfigPanel } from "./builtin/activity-feed-adapters"

import {
  SetupChecklistAdapter,
  SetupChecklistConfigPanel,
} from "./builtin/setup-checklist-adapters"

// ---------------------------------------------------------------------------
// core/stat
// ---------------------------------------------------------------------------

registerWidget<StatWidgetConfig>({
  type: "core/stat",
  labelKey: "dashboard.widgetRegistry.widgets.stat.label",
  icon: "BarChart3",
  category: "stats",
  configSchema: statWidgetConfigSchema,
  defaultConfig: { statKey: "total" },
  component: StatWidgetAdapter,
  minColumnSpan: 3,
  ConfigPanel: StatConfigPanel,
})

// ---------------------------------------------------------------------------
// core/line-chart, core/bar-chart, core/area-chart
// ---------------------------------------------------------------------------

registerWidget<ChartWidgetConfig>({
  type: "core/line-chart",
  labelKey: "dashboard.widgetRegistry.widgets.lineChart.label",
  icon: "LineChart",
  category: "charts",
  configSchema: chartWidgetConfigSchema,
  defaultConfig: { seedSlug: "" },
  component: makeTimeseriesChartAdapter("line", "dashboard.widgetRegistry.widgets.lineChart.label", LineChart),
  minColumnSpan: 4,
  ConfigPanel: TimeseriesChartConfigPanel,
})

registerWidget<ChartWidgetConfig>({
  type: "core/bar-chart",
  labelKey: "dashboard.widgetRegistry.widgets.barChart.label",
  icon: "BarChart3",
  category: "charts",
  configSchema: chartWidgetConfigSchema,
  defaultConfig: { seedSlug: "" },
  component: makeTimeseriesChartAdapter("bar", "dashboard.widgetRegistry.widgets.barChart.label", BarChart3),
  minColumnSpan: 4,
  ConfigPanel: TimeseriesChartConfigPanel,
})

registerWidget<ChartWidgetConfig>({
  type: "core/area-chart",
  labelKey: "dashboard.widgetRegistry.widgets.areaChart.label",
  icon: "AreaChart",
  category: "charts",
  configSchema: chartWidgetConfigSchema,
  defaultConfig: { seedSlug: "" },
  component: makeTimeseriesChartAdapter("area", "dashboard.widgetRegistry.widgets.areaChart.label", AreaChart),
  minColumnSpan: 4,
  ConfigPanel: TimeseriesChartConfigPanel,
})

// ---------------------------------------------------------------------------
// core/pie-chart
// ---------------------------------------------------------------------------

registerWidget<PieChartWidgetConfig>({
  type: "core/pie-chart",
  labelKey: "dashboard.widgetRegistry.widgets.pieChart.label",
  icon: "PieChart",
  category: "charts",
  configSchema: pieChartWidgetConfigSchema,
  defaultConfig: { seedSlug: "", column: "" },
  component: PieChartAdapter,
  minColumnSpan: 4,
  ConfigPanel: PieChartConfigPanel,
})

// ---------------------------------------------------------------------------
// core/percentage-bar
// ---------------------------------------------------------------------------

registerWidget<PercentageBarWidgetConfig>({
  type: "core/percentage-bar",
  labelKey: "dashboard.widgetRegistry.widgets.percentageBar.label",
  icon: "Percent",
  category: "charts",
  configSchema: percentageBarWidgetConfigSchema,
  defaultConfig: { seedSlug: "", column: "" },
  component: PercentageBarAdapter,
  minColumnSpan: 4,
  ConfigPanel: PercentageBarConfigPanel,
})

// ---------------------------------------------------------------------------
// core/data-table
// ---------------------------------------------------------------------------

registerWidget<DataTableWidgetConfig>({
  type: "core/data-table",
  labelKey: "dashboard.widgetRegistry.widgets.dataTable.label",
  icon: "Table",
  category: "content",
  configSchema: dataTableWidgetConfigSchema,
  defaultConfig: { seedSlug: "" },
  component: DataTableAdapter,
  minColumnSpan: 4,
  ConfigPanel: DataTableConfigPanel,
})

// ---------------------------------------------------------------------------
// core/text
// ---------------------------------------------------------------------------

registerWidget<TextWidgetConfig>({
  type: "core/text",
  labelKey: "dashboard.widgetRegistry.widgets.text.label",
  icon: "Type",
  category: "system",
  configSchema: textWidgetConfigSchema,
  defaultConfig: { content: "" },
  component: TextAdapter,
  minColumnSpan: 2,
  ConfigPanel: TextConfigPanel,
})

// ---------------------------------------------------------------------------
// core/recent-activity
// ---------------------------------------------------------------------------

registerWidget<EmptyWidgetConfig>({
  type: "core/recent-activity",
  labelKey: "dashboard.widgetRegistry.widgets.recentActivity.label",
  icon: "History",
  category: "content",
  configSchema: emptyWidgetConfigSchema,
  defaultConfig: {},
  component: RecentActivityAdapter,
  minColumnSpan: 6,
})

// ---------------------------------------------------------------------------
// core/system-health
// ---------------------------------------------------------------------------

registerWidget<EmptyWidgetConfig>({
  type: "core/system-health",
  labelKey: "dashboard.widgetRegistry.widgets.systemHealth.label",
  icon: "HeartPulse",
  category: "system",
  configSchema: emptyWidgetConfigSchema,
  defaultConfig: {},
  component: SystemHealthAdapter,
  minColumnSpan: 4,
})

// ---------------------------------------------------------------------------
// core/content-pulse
// ---------------------------------------------------------------------------

registerWidget<EmptyWidgetConfig>({
  type: "core/content-pulse",
  labelKey: "dashboard.widgetRegistry.widgets.contentPulse.label",
  icon: "PieChart",
  category: "charts",
  configSchema: emptyWidgetConfigSchema,
  defaultConfig: {},
  component: ContentPulseAdapter,
  minColumnSpan: 4,
})

// ---------------------------------------------------------------------------
// core/ai-insights
// ---------------------------------------------------------------------------

registerWidget<EmptyWidgetConfig>({
  type: "core/ai-insights",
  labelKey: "dashboard.widgetRegistry.widgets.aiInsights.label",
  icon: "Sparkles",
  category: "content",
  configSchema: emptyWidgetConfigSchema,
  defaultConfig: {},
  component: AIInsightsAdapter,
  minColumnSpan: 4,
})

// ---------------------------------------------------------------------------
// core/quick-actions
// ---------------------------------------------------------------------------

registerWidget<EmptyWidgetConfig>({
  type: "core/quick-actions",
  labelKey: "dashboard.widgetRegistry.widgets.quickActions.label",
  icon: "Zap",
  category: "content",
  configSchema: emptyWidgetConfigSchema,
  defaultConfig: {},
  component: QuickActionsAdapter,
  minColumnSpan: 3,
})

// ---------------------------------------------------------------------------
// core/recent-content
// ---------------------------------------------------------------------------

registerWidget<RecentContentWidgetConfig>({
  type: "core/recent-content",
  labelKey: "dashboard.widgetRegistry.widgets.recentContent.label",
  icon: "Clock",
  category: "content",
  configSchema: recentContentWidgetConfigSchema,
  defaultConfig: { seedSlug: "", variant: "list" },
  component: RecentContentAdapter,
  minColumnSpan: 6,
  ConfigPanel: RecentContentConfigPanel,
})

// ---------------------------------------------------------------------------
// core/quick-draft
// ---------------------------------------------------------------------------

registerWidget<QuickDraftWidgetConfig>({
  type: "core/quick-draft",
  labelKey: "dashboard.widgetRegistry.widgets.quickDraft.label",
  icon: "FilePlus",
  category: "content",
  configSchema: quickDraftWidgetConfigSchema,
  defaultConfig: { variant: "minimal" },
  component: QuickDraftAdapter,
  minColumnSpan: 3,
  ConfigPanel: QuickDraftConfigPanel,
})

// ---------------------------------------------------------------------------
// core/pending-drafts
// ---------------------------------------------------------------------------

registerWidget<PendingDraftsWidgetConfig>({
  type: "core/pending-drafts",
  labelKey: "dashboard.widgetRegistry.widgets.pendingDrafts.label",
  icon: "ClipboardList",
  category: "content",
  configSchema: pendingDraftsWidgetConfigSchema,
  defaultConfig: { seedSlug: "", variant: "list" },
  component: PendingDraftsAdapter,
  minColumnSpan: 4,
  ConfigPanel: PendingDraftsConfigPanel,
})

// ---------------------------------------------------------------------------
// core/publication-stats
// ---------------------------------------------------------------------------

registerWidget<PublicationStatsWidgetConfig>({
  type: "core/publication-stats",
  labelKey: "dashboard.widgetRegistry.widgets.publicationStats.label",
  icon: "BarChart3",
  category: "stats",
  configSchema: publicationStatsWidgetConfigSchema,
  defaultConfig: { variant: "trio" },
  component: PublicationStatsAdapter,
  minColumnSpan: 3,
  ConfigPanel: PublicationStatsConfigPanel,
})

// ---------------------------------------------------------------------------
// core/site-status
// ---------------------------------------------------------------------------

registerWidget<SiteStatusWidgetConfig>({
  type: "core/site-status",
  labelKey: "dashboard.widgetRegistry.widgets.siteStatus.label",
  icon: "Wifi",
  category: "system",
  configSchema: siteStatusWidgetConfigSchema,
  defaultConfig: { variant: "badge" },
  component: SiteStatusAdapter,
  minColumnSpan: 2,
  ConfigPanel: SiteStatusConfigPanel,
})

// ---------------------------------------------------------------------------
// core/storage
// ---------------------------------------------------------------------------

registerWidget<StorageWidgetConfig>({
  type: "core/storage",
  labelKey: "dashboard.widgetRegistry.widgets.storage.label",
  icon: "HardDrive",
  category: "system",
  configSchema: storageWidgetConfigSchema,
  defaultConfig: { variant: "gauge" },
  component: StorageAdapter,
  minColumnSpan: 2,
  ConfigPanel: StorageConfigPanel,
})

// ---------------------------------------------------------------------------
// core/media-gallery
// ---------------------------------------------------------------------------

registerWidget<MediaGalleryWidgetConfig>({
  type: "core/media-gallery",
  labelKey: "dashboard.widgetRegistry.widgets.mediaGallery.label",
  icon: "Images",
  category: "content",
  configSchema: mediaGalleryWidgetConfigSchema,
  defaultConfig: { seedSlug: "", variant: "grid" },
  component: MediaGalleryAdapter,
  minColumnSpan: 6,
  ConfigPanel: MediaGalleryConfigPanel,
})

// ---------------------------------------------------------------------------
// core/activity-feed
// ---------------------------------------------------------------------------

registerWidget<ActivityFeedWidgetConfig>({
  type: "core/activity-feed",
  labelKey: "dashboard.widgetRegistry.widgets.activityFeed.label",
  icon: "Activity",
  category: "content",
  configSchema: activityFeedWidgetConfigSchema,
  defaultConfig: { seedSlug: "", variant: "feed" },
  component: ActivityFeedAdapter,
  minColumnSpan: 4,
  ConfigPanel: ActivityFeedConfigPanel,
})

// ---------------------------------------------------------------------------
// core/setup-checklist
// ---------------------------------------------------------------------------

registerWidget<SetupChecklistWidgetConfig>({
  type: "core/setup-checklist",
  labelKey: "dashboard.widgetRegistry.widgets.setupChecklist.label",
  icon: "ListChecks",
  category: "system",
  configSchema: setupChecklistWidgetConfigSchema,
  defaultConfig: { variant: "full" },
  component: SetupChecklistAdapter,
  minColumnSpan: 12,
  ConfigPanel: SetupChecklistConfigPanel,
})
