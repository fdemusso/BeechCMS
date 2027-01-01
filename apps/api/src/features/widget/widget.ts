// SPDX-License-Identifier: BUSL-1.1
// Copyright (c) 2024–2026 Flavio De Musso. All rights reserved.
// See LICENSE in the repository root for license terms.

/// <reference types="@cloudflare/workers-types" />
import { Hono } from 'hono'
import { checkWidgetFilter, deserializeFromDb, isLocalizedBranch, resolveClassification, widgetFilterKind } from '@beechcms/core'
import type {
  ActorContext,
  AggregateFormula,
  Seed,
  TimeWindow,
  WidgetFilter,
  WidgetFilterScope,
  WidgetWindow,
} from '@beechcms/core'
import type { Context } from 'hono'
import type { Env, Variables } from '../../types'
import { loadLocaleConfig } from '../../shared/localization/locale-config'
import { applyVisibility } from '../../shared/policies/apply-policies'
import { zodQuery } from '../../shared/utils/zod-query'
import {
  widgetAggregateQuerySchema,
  widgetDistributionQuerySchema,
  widgetLeaderboardQuerySchema,
  widgetListQuerySchema,
  widgetTimeseriesQuerySchema,
} from './widget.schema'
import { parseWidgetFilters, resolveWidgetFilters } from './widget-filter-resolver'
import {
  assertColumnExposed,
  assertFormulaColumns,
  assertGroupable,
  assertSearchable,
  assertSortable,
} from './widget-access'


const DEFAULT_LEADERBOARD_LIMIT = 10
const MAXIMUM_LEADERBOARD_LIMIT = 100
const DEFAULT_LIST_LIMIT = 25
const MAXIMUM_LIST_LIMIT = 100
const DEFAULT_DISTRIBUTION_LIMIT = 8
const MAXIMUM_DISTRIBUTION_LIMIT = 24
const COUNT_FORMULA: AggregateFormula = { op: 'count' }

function parseFormula(raw: string | undefined): AggregateFormula | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null || !Object.hasOwn(parsed, 'op')) return null
    
    const allowedOps = ['count', 'sum', 'avg', 'min', 'max', 'countWhere', 'percentageOf']
    if (!allowedOps.includes((parsed as AggregateFormula).op)) return null

    return parsed as AggregateFormula
  } catch {
    return null
  }
}

/** The timeseries route also takes a plain word, with the column in its own parameter. */
function parseTimeseriesFormula(
  raw: string,
  valueColumn: string | undefined,
): { ok: true; formula: AggregateFormula } | { ok: false; detail: string } {
  if (raw.startsWith('{')) {
    const formula = parseFormula(raw)
    return formula ? { ok: true, formula } : { ok: false, detail: 'Invalid formula parameter' }
  }
  if (raw === 'count') return { ok: true, formula: { op: 'count' } }
  if (!valueColumn) return { ok: false, detail: 'valueColumn is required when formula is not count' }
  if (raw === 'sum' || raw === 'avg') return { ok: true, formula: { op: raw, column: valueColumn } }
  return { ok: false, detail: 'formula must be sum, avg, or count' }
}

function parseWindow(raw: string | undefined): TimeWindow {
  if (raw === 'week' || raw === 'month' || raw === 'year' || raw === 'all') return raw
  return 'all'
}

/**
 * Resolves the effective query window: an explicit `from`/`to` unix-second
 * range takes priority over the `window` preset, allowing the dashboard to
 * pin widgets to a custom date reference.
 */
function parseWidgetWindow(query: { window?: string; from?: string; to?: string }): WidgetWindow {
  const from = Number.parseInt(query.from ?? '', 10)
  const to = Number.parseInt(query.to ?? '', 10)
  if (Number.isFinite(from) && Number.isFinite(to) && from <= to) {
    return { from, to }
  }
  return parseWindow(query.window)
}

function parseBoundedInt(raw: string | undefined, fallback: number, maximum: number, minimum = 1): number {
  const parsed = Number.parseInt(raw ?? String(fallback), 10)
  if (!Number.isFinite(parsed) || parsed < minimum) return fallback
  return Math.min(parsed, maximum)
}

function resolveActor(context: Context<{ Bindings: Env; Variables: Variables }>): ActorContext {
  const jwtPayload = context.get('jwtPayload')
  return context.get('actor') ?? {
    type: 'authenticated',
    userId: jwtPayload?.sub,
  }
}

function problem(status: number, title: string, detail: string) {
  return { type: 'about:blank', title, status, detail }
}

function isUnsafeColumnError(error: unknown): boolean {
  return error instanceof Error && error.message === 'UNSAFE_COLUMN'
}

/** A filter compares whole days of the site time zone when it names a relative day or an instant column. */
function needsTimeZone(seed: Seed, { column, compare }: WidgetFilter): boolean {
  if (compare?.kind === 'date') return true
  return compare?.kind === 'value' && widgetFilterKind(seed, column) === 'instant'
}

/**
 * The entries the `filters` parameter selects, or why it cannot be applied. A filter is never skipped.
 * Settings are read only when a filter depends on them.
 */
async function readFilterScope(
  context: Context<{ Bindings: Env; Variables: Variables }>,
  seed: Seed,
  actor: ActorContext,
): Promise<{ ok: true; scope?: WidgetFilterScope } | { ok: false; detail: string }> {
  const parsed = parseWidgetFilters(context.req.query('filters'))
  if (!parsed.ok) return parsed
  const { filters } = parsed
  if (filters.length === 0) return { ok: true }

  for (const [index, filter] of filters.entries()) {
    const [issue] = checkWidgetFilter(seed, filter, actor)
    if (issue) return { ok: false, detail: `Invalid filter ${index + 1} on '${filter.column}': ${issue.problem}` }
  }

  const timeZone = filters.some((filter) => needsTimeZone(seed, filter))
    ? (await context.get('siteSettingsRepository').getAll()).timezone
    : 'UTC'
  const isTranslatable = filters.some((filter) =>
    seed.branches.some((branch) => branch.alias === filter.column && isLocalizedBranch(branch)) ||
    seed.branches.some(
      (branch) => filter.compare?.kind === 'field' && branch.alias === filter.compare.column && isLocalizedBranch(branch),
    ),
  )
  const localeConfig = isTranslatable ? await loadLocaleConfig(context.get('siteSettingsRepository'), seed) : null

  return {
    ok: true,
    scope: {
      filters: resolveWidgetFilters(filters, seed, { nowMs: context.get('clock').now(), timeZone }),
      // Filters compare the default language, as the content lists do.
      locale: localeConfig ? { code: localeConfig.defaultLocale, config: localeConfig } : undefined,
    },
  }
}

interface FormulaQuery {
  seed: Seed
  formula: AggregateFormula
  window: WidgetWindow
  scope?: WidgetFilterScope
}

/** The checks, and the failure answers, that every widget computing one formula over one seed shares. */
async function runFormulaQuery<TResult>(
  context: Context<{ Bindings: Env; Variables: Variables }>,
  seedSlug: string,
  widgetName: string,
  run: (query: FormulaQuery) => Promise<TResult>,
): Promise<{ ok: true; result: TResult } | { ok: false; status: 400 | 404 | 500; problem: ReturnType<typeof problem> }> {
  const fail = (status: 400 | 404 | 500, title: string, detail: string) =>
    ({ ok: false as const, status, problem: problem(status, title, detail) })

  const seed = context.get('getSeed')(seedSlug)
  if (!seed) return fail(404, 'Not Found', `Seed '${seedSlug}' not found`)

  const formula = parseFormula(context.req.query('formula'))
  if (!formula) return fail(400, 'Bad Request', 'Invalid or missing formula parameter (must be JSON)')

  const window = parseWidgetWindow(context.req.query())

  try {
    const actor = resolveActor(context)
    assertFormulaColumns(seed, formula, actor)
    const filtered = await readFilterScope(context, seed, actor)
    if (!filtered.ok) return fail(400, 'Bad Request', filtered.detail)
    return { ok: true, result: await run({ seed, formula, window, scope: filtered.scope }) }
  } catch (error) {
    if (isUnsafeColumnError(error)) return fail(400, 'Bad Request', 'Invalid column reference')
    console.error(`[widget/${widgetName}] DB error:`, error)
    return fail(500, 'Internal Server Error', 'Database error')
  }
}

/** Change against the previous period, in percent with one decimal. From zero, any change counts as 100%. */
function percentageChangeOf(currentValue: number, previousValue: number): number {
  if (previousValue !== 0) {
    return Math.round(((currentValue - previousValue) / Math.abs(previousValue)) * 1000) / 10
  }
  if (currentValue > 0) return 100
  return currentValue < 0 ? -100 : 0
}

function trendOf(percentageChange: number): 'up' | 'down' | 'flat' {
  if (percentageChange > 0) return 'up'
  return percentageChange < 0 ? 'down' : 'flat'
}

const widgetApp = new Hono<{ Bindings: Env; Variables: Variables }>()
  .get('/aggregate/:seed', zodQuery(widgetAggregateQuerySchema), async (context) => {
    const outcome = await runFormulaQuery(context, context.req.param('seed'), 'aggregate', async ({ seed, formula, window, scope }) => ({
      value: await context.get('widgetRepository').aggregate(seed, formula, window, scope),
      window,
    }))
    if (!outcome.ok) return context.json(outcome.problem, outcome.status)
    return context.json(outcome.result, 200)
  })

  .get('/growth/:seed', zodQuery(widgetAggregateQuerySchema), async (context) => {
    const outcome = await runFormulaQuery(context, context.req.param('seed'), 'growth', async ({ seed, formula, window, scope }) => {
      const { currentValue, previousValue } = await context.get('widgetRepository').growth(seed, formula, window, scope)
      const percentageChange = percentageChangeOf(currentValue, previousValue)
      return { current: currentValue, previous: previousValue, percentageChange, trend: trendOf(percentageChange) }
    })
    if (!outcome.ok) return context.json(outcome.problem, outcome.status)
    return context.json(outcome.result, 200)
  })

  .get('/leaderboard/:seed', zodQuery(widgetLeaderboardQuerySchema), async (context) => {
    const seedSlug = context.req.param('seed')
    const seed = context.get('getSeed')(seedSlug)
    if (!seed) return context.json(problem(404, 'Not Found', `Seed '${seedSlug}' not found`), 404)

    const scoreColumn = context.req.query('scoreColumn')
    if (!scoreColumn) return context.json(problem(400, 'Bad Request', 'Missing scoreColumn parameter'), 400)

    const limit = parseBoundedInt(context.req.query('limit'), DEFAULT_LEADERBOARD_LIMIT, MAXIMUM_LEADERBOARD_LIMIT)
    const orderDirection: 'ASC' | 'DESC' = context.req.query('orderDir') === 'asc' ? 'ASC' : 'DESC'

    try {
      const actor = resolveActor(context)
      assertColumnExposed(seed, scoreColumn, actor)
      const entries = await context
        .get('widgetRepository')
        .leaderboard(seed, { scoreColumn, limit, orderDirection })

      const privacyService = context.get('privacyService')
      const displayBranch = seed.branches.find(b => b.alias === seed.displayNameAlias)
      const displayResolved = displayBranch ? resolveClassification(displayBranch) : null

      const processedEntries = await Promise.all(
        entries.map(async (entry) => {
          let label = entry.label
          if (displayBranch) {
            const visible = applyVisibility({ [displayBranch.alias]: label }, seed, actor)
            if (!Object.hasOwn(visible, displayBranch.alias)) return { ...entry, label: entry.id }
            label = visible[displayBranch.alias] as typeof label
          }
          if (
            label !== '••••••••' &&
            displayResolved?.storage === 'encrypt' &&
            privacyService &&
            typeof label === 'string' &&
            label !== ''
          ) {
            try {
              label = await privacyService.decrypt(label)
            } catch {
              // retain raw label if decryption fails
            }
          }
          return { ...entry, label }
        })
      )

      return context.json(processedEntries, 200)
    } catch (error) {
      if (isUnsafeColumnError(error)) return context.json(problem(400, 'Bad Request', 'Invalid column reference'), 400)
      console.error('[widget/leaderboard] DB error:', error)
      return context.json(problem(500, 'Internal Server Error', 'Database error'), 500)
    }
  })

  .get('/list/:seed', zodQuery(widgetListQuerySchema), async (context) => {
    const seedSlug = context.req.param('seed')
    const seed = context.get('getSeed')(seedSlug)
    if (!seed) return context.json(problem(404, 'Not Found', `Seed '${seedSlug}' not found`), 404)

    const query = context.req.query()
    const limit = parseBoundedInt(query.limit, DEFAULT_LIST_LIMIT, MAXIMUM_LIST_LIMIT)
    const offsetRaw = Number.parseInt(query.offset ?? '0', 10)
    const offset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0
    const search = query.search?.trim() || undefined
    const orderByColumn = query.orderBy || undefined
    const orderDirection: 'ASC' | 'DESC' = query.orderDir === 'desc' ? 'DESC' : 'ASC'

    try {
      const actor = resolveActor(context)
      if (search) assertSearchable(seed, actor)
      if (orderByColumn) assertSortable(seed, orderByColumn, actor)
      const filtered = await readFilterScope(context, seed, actor)
      if (!filtered.ok) return context.json(problem(400, 'Bad Request', filtered.detail), 400)

      const { entries, totalCount } = await context.get('widgetRepository').list(seed, {
        limit,
        offset,
        search,
        scope: filtered.scope,
        orderByColumn,
        orderDirection,
      })

      const privacyService = context.get('privacyService')
      const deserializedEntries = await Promise.all(
        entries.map(async row => {
          const data: Record<string, unknown> = Object.create(null)
          for (const branch of seed.branches) {
            let rawValue = Object.hasOwn(row, branch.alias) ? row[branch.alias] : null
            const resolved = resolveClassification(branch)
            if (
              resolved.storage === 'encrypt' &&
              privacyService &&
              typeof rawValue === 'string' &&
              rawValue !== ''
            ) {
              try {
                rawValue = await privacyService.decrypt(rawValue)
              } catch {
                // retain raw value if decryption fails
              }
            }
            data[branch.alias] = deserializeFromDb(branch, rawValue ?? null)
          }
          return {
            id: row.id as string,
            slug: (row.slug as string | null) ?? '',
            status: row.status as string,
            createdAt: (row.created_at as number) ?? 0,
            updatedAt: (row.updated_at as number) ?? 0,
            ...applyVisibility(data, seed, actor),
          }
        })
      )

      return context.json({ entries: deserializedEntries, total: totalCount }, 200)
    } catch (error) {
      if (isUnsafeColumnError(error)) return context.json(problem(400, 'Bad Request', 'Invalid column reference'), 400)
      console.error('[widget/list] DB error:', error)
      return context.json(problem(500, 'Internal Server Error', 'Database error'), 500)
    }
  })

  .get('/timeseries/:seed', zodQuery(widgetTimeseriesQuerySchema), async (context) => {
    const seedSlug = context.req.param('seed')
    const seed = context.get('getSeed')(seedSlug)
    if (!seed) return context.json(problem(404, 'Not Found', `Seed '${seedSlug}' not found`), 404)

    const groupColumn = context.req.query('groupColumn') ?? 'created_at'
    const window = parseWidgetWindow(context.req.query())
    const parsed = parseTimeseriesFormula(context.req.query('formula') ?? 'count', context.req.query('valueColumn'))
    if (!parsed.ok) return context.json(problem(400, 'Bad Request', parsed.detail), 400)

    try {
      const actor = resolveActor(context)
      assertColumnExposed(seed, groupColumn, actor)
      assertFormulaColumns(seed, parsed.formula, actor)
      const filtered = await readFilterScope(context, seed, actor)
      if (!filtered.ok) return context.json(problem(400, 'Bad Request', filtered.detail), 400)
      const points = await context
        .get('widgetRepository')
        .timeseries(seed, parsed.formula, window, groupColumn, filtered.scope)
      return context.json({ points }, 200)
    } catch (error) {
      if (isUnsafeColumnError(error)) return context.json(problem(400, 'Bad Request', 'Invalid column reference'), 400)
      console.error('[widget/timeseries] DB error:', error)
      return context.json(problem(500, 'Internal Server Error', 'Database error'), 500)
    }
  })

  .get('/distribution/:seed', zodQuery(widgetDistributionQuerySchema), async (context) => {
    const seedSlug = context.req.param('seed')
    const seed = context.get('getSeed')(seedSlug)
    if (!seed) return context.json(problem(404, 'Not Found', `Seed '${seedSlug}' not found`), 404)

    const column = context.req.query('column')
    if (!column) return context.json(problem(400, 'Bad Request', 'Missing column parameter'), 400)

    const window = parseWidgetWindow(context.req.query())
    const limit = parseBoundedInt(context.req.query('limit'), DEFAULT_DISTRIBUTION_LIMIT, MAXIMUM_DISTRIBUTION_LIMIT)

    const rawFormula = context.req.query('formula')
    const formula = rawFormula === undefined ? COUNT_FORMULA : parseFormula(rawFormula)
    if (formula?.op !== 'count' && formula?.op !== 'sum') {
      return context.json(problem(400, 'Bad Request', 'formula must be the JSON of a count or a sum'), 400)
    }

    try {
      const actor = resolveActor(context)
      assertGroupable(seed, column, actor)
      assertFormulaColumns(seed, formula, actor)
      const filtered = await readFilterScope(context, seed, actor)
      if (!filtered.ok) return context.json(problem(400, 'Bad Request', filtered.detail), 400)
      const distribution = await context
        .get('widgetRepository')
        .distribution(seed, { column, formula, window, limit, scope: filtered.scope })
      return context.json(distribution, 200)
    } catch (error) {
      if (isUnsafeColumnError(error)) return context.json(problem(400, 'Bad Request', 'Invalid column reference'), 400)
      console.error('[widget/distribution] DB error:', error)
      return context.json(problem(500, 'Internal Server Error', 'Database error'), 500)
    }
  })

export { widgetApp }
