// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

/**
 * Options of the built-in dashboard widgets: the one definition read by the save validation, the home, the
 * builder and the widget catalog. Objects are strict and nothing falls back to a default, so a wrong option
 * is reported instead of being dropped. Each `.describe()` is printed by the catalog.
 */

import { z } from 'zod'
import { DASHBOARD_ICON_NAMES } from '../engine/seeds/dashboard-icons.js'
import { MAX_WIDGET_FILTERS, widgetFilterSchema } from './widget-filters.js'

export const WIDGET_TIME_WINDOWS = ['week', 'month', 'year', 'all'] as const
export const MAX_TABLE_WIDGET_PAGE_SIZE = 25
export const MAX_PIE_WIDGET_SLICES = 24
export const MAX_TABLE_WIDGET_COLUMNS = 20
const MAX_STAT_LABEL = 80
const MAX_STAT_AFFIX = 12
const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

const requiredText = () => z.string().min(1)
const seedSlug = requiredText().describe('Slug of the content type the widget reads.')
/** Each description names the default the widget renders with, so the catalog never promises another one. */
const timeWindow = (fallback: (typeof WIDGET_TIME_WINDOWS)[number]) =>
  z
    .enum(WIDGET_TIME_WINDOWS)
    .optional()
    .describe(`Only entries created in this period; \`all\` means every entry. Default: \`${fallback}\`.`)

const filters = (description: string) =>
  z.array(widgetFilterSchema).max(MAX_WIDGET_FILTERS).optional().describe(description)

export const widgetFormulaSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('count') }),
  z.strictObject({ op: z.literal('sum'), column: requiredText() }),
  z.strictObject({ op: z.literal('avg'), column: requiredText() }),
  z.strictObject({ op: z.literal('min'), column: requiredText() }),
  z.strictObject({ op: z.literal('max'), column: requiredText() }),
  z.strictObject({
    op: z.literal('countWhere'),
    column: requiredText(),
    value: z.union([requiredText(), z.number(), z.boolean(), z.null()]),
  }),
  z.strictObject({ op: z.literal('percentageOf'), numeratorColumn: requiredText(), denominatorColumn: requiredText() }),
])

/** A chart over time plots only these three. */
export const chartFormulaSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('count') }),
  z.strictObject({ op: z.literal('sum'), column: requiredText() }),
  z.strictObject({ op: z.literal('avg'), column: requiredText() }),
])

/** The slices of a whole: only these two add up to it. */
export const distributionFormulaSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('count') }),
  z.strictObject({ op: z.literal('sum'), column: requiredText() }),
])

export const statWidgetConfigSchema = z.strictObject({
  statKey: z
    .enum(['total', 'visitors', 'traffic', 'storage'])
    .optional()
    .describe('Site-wide number shown when no content type is set. Default: `total`.'),
  seedSlug: seedSlug.optional(),
  formula: widgetFormulaSchema
    .optional()
    .describe(
      'What to compute over the content type: `sum`, `avg`, `min`, `max` and `percentageOf` take number fields; `countWhere` takes a plain field (not rich text, JSON, repeater, group or file) and the value to match. Default: `count`.',
    ),
  window: timeWindow('month'),
  filters: filters('Count only the entries that match every filter. `window` still applies: `all` counts every entry.'),
  label: z.string().max(MAX_STAT_LABEL).optional().describe('Text shown above the number.'),
  icon: z.enum(DASHBOARD_ICON_NAMES).optional().describe('Icon shown on the card.'),
  showTrend: z.boolean().optional().describe('Show the change against the previous period and the trend line. `window: all` has the line only. Default: true.'),
  trendStyle: z.enum(['line', 'bar', 'none']).optional().describe('How the trend is drawn; `none` leaves only the change. Default: `line`.'),
  lowerIsBetter: z.boolean().optional().describe('Color a decrease as good and an increase as bad. Default: false.'),
  prefix: z.string().min(1).max(MAX_STAT_AFFIX).optional().describe('Text before the number, such as a currency symbol.'),
  suffix: z.string().min(1).max(MAX_STAT_AFFIX).optional().describe('Text after the number, such as a unit.'),
  target: z.number().positive().optional().describe('Goal shown under the number, with a bar for how much of it is reached.'),
})

export const chartWidgetConfigSchema = z.strictObject({
  seedSlug,
  formula: chartFormulaSchema
    .optional()
    .describe('What to plot: `count`, or `sum` / `avg` of a number field. Default: `count`.'),
  window: timeWindow('month'),
  groupColumn: requiredText()
    .optional()
    .describe('Date field that buckets the points: `created_at`, `updated_at` or a date field. Default: `created_at`.'),
  color: z
    .string()
    .regex(HEX_COLOR, { error: 'a hex color with 3 or 6 digits, such as #3b82f6' })
    .optional()
    .describe('Hex color of the series.'),
})

/** The options of the widgets that split a content type into parts of a whole. */
const sharesOptions = {
  seedSlug,
  column: requiredText().describe(
    'Field whose values make the slices: a system column or a plain field that is not rich text, JSON, repeater, group or file.',
  ),
  formula: distributionFormulaSchema
    .optional()
    .describe('What each slice measures: `count` of the entries, or `sum` of a number field. Default: `count`.'),
  window: timeWindow('all'),
  filters: filters('Count only the entries that match every filter.'),
  limit: z.number().int().min(1).max(MAX_PIE_WIDGET_SLICES).optional().describe('Slices drawn by name, largest first; the rest are grouped into one. Only the first five have a color. Default: 5.'),
}

export const pieChartWidgetConfigSchema = z.strictObject({
  ...sharesOptions,
  donut: z.boolean().optional().describe('Draw a ring instead of a full circle. Default: true.'),
  half: z.boolean().optional().describe('Draw only the upper half. Default: false.'),
})

export const percentageBarWidgetConfigSchema = z.strictObject(sharesOptions)

export const dataTableWidgetConfigSchema = z.strictObject({
  seedSlug,
  columns: z
    .array(requiredText())
    .min(1)
    .max(MAX_TABLE_WIDGET_COLUMNS)
    .optional()
    .describe('Field aliases to show, in order; system columns are not allowed. Default: the first four visible fields.'),
  filters: filters('Show only the entries that match every filter.'),
  pageSize: z.number().int().min(1).max(MAX_TABLE_WIDGET_PAGE_SIZE).optional().describe('Rows per page. Default: 5.'),
  orderByColumn: requiredText().optional().describe('System column or sortable field that orders the rows. Default: `created_at`.'),
  orderDirection: z.enum(['ASC', 'DESC']).optional().describe('Sort direction. Default: `ASC`.'),
})

export const textWidgetConfigSchema = z.strictObject({
  content: z.string().describe('Text to show; may be empty.'),
  align: z.enum(['left', 'center']).optional().describe('Text alignment. Default: `left`.'),
})

const variantOf = <const T extends [string, ...string[]]>(values: T, fallback: T[number]) =>
  z.enum(values).optional().describe(`Layout of the card. Default: \`${fallback}\`.`)

export const recentContentWidgetConfigSchema = z.strictObject({ seedSlug, variant: variantOf(['list', 'cards'], 'list') })
export const pendingDraftsWidgetConfigSchema = z.strictObject({ seedSlug, variant: variantOf(['counter', 'list'], 'list') })
export const publicationStatsWidgetConfigSchema = z.strictObject({ variant: variantOf(['trio', 'single'], 'single') })
export const quickDraftWidgetConfigSchema = z.strictObject({ variant: variantOf(['minimal', 'expanded'], 'minimal') })
export const setupChecklistWidgetConfigSchema = z.strictObject({ variant: variantOf(['full', 'compact'], 'full') })
export const emptyWidgetConfigSchema = z.strictObject({})

export const activityFeedWidgetConfigSchema = z.strictObject({
  seedSlug,
  variant: variantOf(['feed', 'compact'], 'feed'),
  limit: z.number().int().positive().optional().describe('Maximum number of rows.'),
})
export const mediaGalleryWidgetConfigSchema = z.strictObject({ seedSlug, variant: variantOf(['grid', 'unused'], 'grid') })
export const siteStatusWidgetConfigSchema = z.strictObject({ variant: variantOf(['badge', 'pill-row'], 'badge') })
export const storageWidgetConfigSchema = z.strictObject({
  variant: variantOf(['bar', 'gauge'], 'bar'),
  totalBytes: z.number().positive().optional().describe('Storage quota in bytes.'),
})

export type WidgetFormula = z.infer<typeof widgetFormulaSchema>
export type ChartFormula = z.infer<typeof chartFormulaSchema>
export type StatWidgetConfig = z.infer<typeof statWidgetConfigSchema>
export type ChartWidgetConfig = z.infer<typeof chartWidgetConfigSchema>
export type PieChartWidgetConfig = z.infer<typeof pieChartWidgetConfigSchema>
export type PercentageBarWidgetConfig = z.infer<typeof percentageBarWidgetConfigSchema>
export type DataTableWidgetConfig = z.infer<typeof dataTableWidgetConfigSchema>
export type TextWidgetConfig = z.infer<typeof textWidgetConfigSchema>
export type RecentContentWidgetConfig = z.infer<typeof recentContentWidgetConfigSchema>
export type PendingDraftsWidgetConfig = z.infer<typeof pendingDraftsWidgetConfigSchema>
export type PublicationStatsWidgetConfig = z.infer<typeof publicationStatsWidgetConfigSchema>
export type QuickDraftWidgetConfig = z.infer<typeof quickDraftWidgetConfigSchema>
export type SetupChecklistWidgetConfig = z.infer<typeof setupChecklistWidgetConfigSchema>
export type EmptyWidgetConfig = z.infer<typeof emptyWidgetConfigSchema>
export type ActivityFeedWidgetConfig = z.infer<typeof activityFeedWidgetConfigSchema>
export type MediaGalleryWidgetConfig = z.infer<typeof mediaGalleryWidgetConfigSchema>
export type SiteStatusWidgetConfig = z.infer<typeof siteStatusWidgetConfigSchema>
export type StorageWidgetConfig = z.infer<typeof storageWidgetConfigSchema>
