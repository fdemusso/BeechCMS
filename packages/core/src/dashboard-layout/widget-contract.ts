// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { z } from 'zod'
import * as schemas from './widget-config-schemas.js'
import type { WidgetColumnRole } from './widget-columns.js'

export type CoreWidgetType =
  | 'core/stat'
  | 'core/line-chart'
  | 'core/bar-chart'
  | 'core/area-chart'
  | 'core/pie-chart'
  | 'core/percentage-bar'
  | 'core/data-table'
  | 'core/text'
  | 'core/recent-activity'
  | 'core/system-health'
  | 'core/content-pulse'
  | 'core/ai-insights'
  | 'core/quick-actions'
  | 'core/recent-content'
  | 'core/quick-draft'
  | 'core/pending-drafts'
  | 'core/publication-stats'
  | 'core/site-status'
  | 'core/storage'
  | 'core/media-gallery'
  | 'core/activity-feed'
  | 'core/setup-checklist'

/** One option of a widget that names a column of its content type. */
export interface WidgetColumnUse {
  option: string
  alias: string
  role: WidgetColumnRole
}

export interface CoreWidgetContract {
  summary: string
  configSchema: z.ZodType<Record<string, unknown>>
  /** False: the type is switched off. Not offered, not validated, still storable. */
  available: boolean
  example: Record<string, unknown>
}

const contract = (
  summary: string,
  configSchema: z.ZodType<Record<string, unknown>>,
  example: Record<string, unknown>,
): CoreWidgetContract => ({ summary, configSchema, example, available: true })

const switchedOff = (
  summary: string,
  configSchema: z.ZodType<Record<string, unknown>>,
  example: Record<string, unknown>,
): CoreWidgetContract => ({ summary, configSchema, example, available: false })

const chart = (shape: string) =>
  contract(`A ${shape} chart of the entries of a content type over time.`, schemas.chartWidgetConfigSchema, {
    seedSlug: 'articles',
    formula: { op: 'count' },
    groupColumn: 'created_at',
    window: 'month',
  })

export const CORE_WIDGET_CONTRACTS: Readonly<Record<CoreWidgetType, CoreWidgetContract>> = {
  'core/stat': contract(
    'One number: a calculation over a content type, or a site-wide figure.',
    schemas.statWidgetConfigSchema,
    {
      seedSlug: 'articles',
      formula: { op: 'count' },
      window: 'all',
      label: 'Published articles',
      filters: [{ column: 'status', op: 'eq', compare: { kind: 'value', value: 'published' } }],
    },
  ),
  'core/line-chart': chart('line'),
  'core/bar-chart': chart('bar'),
  'core/area-chart': chart('area'),
  'core/pie-chart': contract(
    'The share of entries of a content type for each value of one field, as a ring or a circle.',
    schemas.pieChartWidgetConfigSchema,
    { seedSlug: 'articles', column: 'status', donut: true },
  ),
  'core/percentage-bar': contract(
    'The share of entries of a content type for each value of one field, as one horizontal bar.',
    schemas.percentageBarWidgetConfigSchema,
    { seedSlug: 'articles', column: 'status' },
  ),
  'core/data-table': contract(
    'A paged table of the entries of a content type.',
    schemas.dataTableWidgetConfigSchema,
    {
      seedSlug: 'articles',
      pageSize: 5,
      orderByColumn: 'created_at',
      orderDirection: 'DESC',
      filters: [{ column: 'created_at', op: 'gte', compare: { kind: 'date', expression: '{{today-7}}' } }],
    },
  ),
  'core/text': contract('A free text block written by the author of the dashboard.', schemas.textWidgetConfigSchema, {
    content: 'Welcome to the dashboard.',
    align: 'left',
  }),
  'core/recent-activity': contract('The latest actions recorded on the site.', schemas.emptyWidgetConfigSchema, {}),
  'core/system-health': switchedOff('The health of the services of the site.', schemas.emptyWidgetConfigSchema, {}),
  'core/content-pulse': contract('How the content of the site splits by status.', schemas.emptyWidgetConfigSchema, {}),
  'core/ai-insights': switchedOff('Suggestions about the content of the site.', schemas.emptyWidgetConfigSchema, {}),
  'core/quick-actions': contract('Shortcuts to common actions.', schemas.emptyWidgetConfigSchema, {}),
  'core/recent-content': contract(
    'The newest entries of a content type.',
    schemas.recentContentWidgetConfigSchema,
    { seedSlug: 'articles', variant: 'list' },
  ),
  'core/quick-draft': contract('A small form that saves a new draft.', schemas.quickDraftWidgetConfigSchema, {
    variant: 'minimal',
  }),
  'core/pending-drafts': contract(
    'The entries of a content type that have a draft waiting.',
    schemas.pendingDraftsWidgetConfigSchema,
    { seedSlug: 'articles', variant: 'list' },
  ),
  'core/publication-stats': contract(
    'How many entries are published, in draft and in review.',
    schemas.publicationStatsWidgetConfigSchema,
    { variant: 'trio' },
  ),
  'core/site-status': switchedOff('Whether the site is online.', schemas.siteStatusWidgetConfigSchema, {
    variant: 'badge',
  }),
  'core/storage': switchedOff('How much media storage is used.', schemas.storageWidgetConfigSchema, {
    variant: 'gauge',
  }),
  'core/media-gallery': switchedOff('The media of a content type.', schemas.mediaGalleryWidgetConfigSchema, {
    seedSlug: 'articles',
    variant: 'grid',
  }),
  'core/activity-feed': switchedOff('The latest changes to a content type.', schemas.activityFeedWidgetConfigSchema, {
    seedSlug: 'articles',
    variant: 'feed',
  }),
  'core/setup-checklist': contract('The steps left to set up the site.', schemas.setupChecklistWidgetConfigSchema, {
    variant: 'full',
  }),
}

export function isCoreWidgetType(type: string): type is CoreWidgetType {
  return Object.hasOwn(CORE_WIDGET_CONTRACTS, type)
}

/** False only for a built-in type that is switched off; a type outside the contract counts as available. */
export function isCoreWidgetAvailable(type: string): boolean {
  return !isCoreWidgetType(type) || CORE_WIDGET_CONTRACTS[type].available
}

export interface WidgetCatalogEntry {
  type: CoreWidgetType
  summary: string
  options: Record<string, unknown>
  example: Record<string, unknown>
}

/** Generated from the contracts; available types only, sorted by type. `options` is JSON Schema. */
export function widgetCatalog(): WidgetCatalogEntry[] {
  return (Object.keys(CORE_WIDGET_CONTRACTS) as CoreWidgetType[])
    .filter(isCoreWidgetAvailable)
    .sort()
    .map((type) => {
      const { summary, configSchema, example } = CORE_WIDGET_CONTRACTS[type]
      const options = z.toJSONSchema(configSchema, { io: 'input' }) as Record<string, unknown>
      return { type, summary, options, example }
    })
}
