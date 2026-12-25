// SPDX-License-Identifier: MIT
// Copyright (c) 2024–2026 Flavio De Musso

import { useQuery } from '@tanstack/react-query'
import { isDateRange, type AggregateFormula, type TimeseriesFormula, type WidgetWindow, type TimeseriesPoint, type DistributionSlice, type WidgetFilter } from '@beechcms/core'
import { useWidgetSdkClient, type WidgetSdkClient } from '../provider.js'

const STALE_TIME = 60 * 1000

export interface WidgetAggregateResponse {
  value: number
  window: WidgetWindow
}

/** Serialises a {@link WidgetWindow} into the route's `window` or `from`/`to` query params. */
function windowParams(window: WidgetWindow): { window?: string; from?: string; to?: string } {
  return isDateRange(window) ? { from: String(window.from), to: String(window.to) } : { window }
}

/** No filter sends no parameter. */
function filterParams(filters: readonly WidgetFilter[] | undefined): { filters?: string } {
  return filters?.length ? { filters: JSON.stringify(filters) } : {}
}

export interface WidgetGrowthResponse {
  current: number
  previous: number
  percentageChange: number
  trend: 'up' | 'down' | 'flat'
}

export interface WidgetTimeseriesResponse {
  points: TimeseriesPoint[]
}

export interface WidgetDistributionResponse {
  slices: DistributionSlice[]
}

export interface WidgetListEntry {
  id: string
  slug: string
  status: string
  createdAt: number
  updatedAt: number
  [key: string]: unknown
}

export interface WidgetListResponse {
  entries: WidgetListEntry[]
  total: number
}

export interface WidgetListParams {
  limit: number
  offset: number
  search?: string
  orderByColumn?: string
  orderDirection?: 'ASC' | 'DESC'
  /** Only the entries that match every filter. */
  filters?: readonly WidgetFilter[]
}

/** Translates the formula into the timeseries route's flat `formula`/`valueColumn` params. */
function timeseriesFormulaParams(formula: TimeseriesFormula): { formula: string; valueColumn?: string } {
  switch (formula.op) {
    case 'count':
      return { formula: 'count' }
    case 'sum':
    case 'avg':
      return { formula: formula.op, valueColumn: formula.column }
  }
}

async function fetchWidgetAggregate(
  client: WidgetSdkClient,
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  filters?: readonly WidgetFilter[],
): Promise<WidgetAggregateResponse> {
  const res = await client.aggregate[':seed'].$get({
    param: { seed: seedSlug },
    query: { formula: JSON.stringify(formula), ...windowParams(window), ...filterParams(filters) },
  })
  return res.json()
}

async function fetchWidgetGrowth(
  client: WidgetSdkClient,
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  filters?: readonly WidgetFilter[],
): Promise<WidgetGrowthResponse> {
  const res = await client.growth[':seed'].$get({
    param: { seed: seedSlug },
    query: { formula: JSON.stringify(formula), ...windowParams(window), ...filterParams(filters) },
  })
  return res.json()
}

async function fetchWidgetTimeseries(
  client: WidgetSdkClient,
  seedSlug: string,
  formula: TimeseriesFormula,
  window: WidgetWindow,
  groupColumn: string,
): Promise<WidgetTimeseriesResponse> {
  const res = await client.timeseries[':seed'].$get({
    param: { seed: seedSlug },
    query: { ...timeseriesFormulaParams(formula), groupColumn, ...windowParams(window) },
  })
  return res.json()
}

async function fetchWidgetDistribution(
  client: WidgetSdkClient,
  seedSlug: string,
  column: string,
  window: WidgetWindow,
  limit: number,
): Promise<WidgetDistributionResponse> {
  const res = await client.distribution[':seed'].$get({
    param: { seed: seedSlug },
    query: { column, limit: String(limit), ...windowParams(window) },
  })
  return res.json()
}

async function fetchWidgetList(
  client: WidgetSdkClient,
  seedSlug: string,
  params: WidgetListParams,
): Promise<WidgetListResponse> {
  const res = await client.list[':seed'].$get({
    param: { seed: seedSlug },
    query: {
      limit: String(params.limit),
      offset: String(params.offset),
      search: params.search,
      orderBy: params.orderByColumn,
      orderDir: params.orderDirection?.toLowerCase(),
      ...filterParams(params.filters),
    },
  })
  return res.json()
}

export function useWidgetAggregate(
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  filters?: readonly WidgetFilter[],
) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'aggregate', seedSlug, formula, window, filters ?? []],
    queryFn: () => fetchWidgetAggregate(client, seedSlug, formula, window, filters),
    enabled: !!seedSlug,
    staleTime: STALE_TIME,
  })
}

export function useWidgetGrowth(
  seedSlug: string,
  formula: AggregateFormula,
  window: WidgetWindow,
  filters?: readonly WidgetFilter[],
) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'growth', seedSlug, formula, window, filters ?? []],
    queryFn: () => fetchWidgetGrowth(client, seedSlug, formula, window, filters),
    enabled: !!seedSlug,
    staleTime: STALE_TIME,
  })
}

export function useWidgetTimeseries(
  seedSlug: string,
  formula: TimeseriesFormula,
  window: WidgetWindow,
  groupColumn: string,
) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'timeseries', seedSlug, formula, window, groupColumn],
    queryFn: () => fetchWidgetTimeseries(client, seedSlug, formula, window, groupColumn),
    enabled: !!seedSlug,
    staleTime: STALE_TIME,
  })
}

export function useWidgetDistribution(seedSlug: string, column: string, window: WidgetWindow, limit: number) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'distribution', seedSlug, column, window, limit],
    queryFn: () => fetchWidgetDistribution(client, seedSlug, column, window, limit),
    enabled: !!seedSlug && !!column,
    staleTime: STALE_TIME,
  })
}

export function useWidgetList(seedSlug: string, params: WidgetListParams) {
  const client = useWidgetSdkClient()
  return useQuery({
    queryKey: ['widget', 'list', seedSlug, params],
    queryFn: () => fetchWidgetList(client, seedSlug, params),
    enabled: !!seedSlug,
    staleTime: STALE_TIME,
  })
}
